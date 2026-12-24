import {GRID} from './grid-data.js';
import {LAND} from './land.js';
import {REGIONS,TYPES,edgeSensitivity} from './gridflex-model.js';

const LOC={호남:[126.85,35.55],수도권:[126.99,37.49],충청:[127.25,36.53],영남:[128.72,35.84],강원:[128.45,37.55]};
const PLANTS=new Set(GRID.edges.filter(e=>e[2]===1&&/GSU/i.test(e[3])).map(e=>e[0]));
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const bez=(a,c,b,t)=>[(1-t)**2*a[0]+2*(1-t)*t*c[0]+t*t*b[0],(1-t)**2*a[1]+2*(1-t)*t*c[1]+t*t*b[1]];
const control=(a,b,k)=>{const dx=b[0]-a[0],dy=b[1]-a[1],n=Math.hypot(dx,dy)||1;return [(a[0]+b[0])/2-dy/n*k,(a[1]+b[1])/2+dx/n*k];};
export class GridMap{
  constructor(canvas,callbacks={}){
    this.canvas=canvas;this.ctx=canvas.getContext('2d');this.bg=document.createElement('canvas');this.bctx=this.bg.getContext('2d');
    this.cb=callbacks;this.zoom=1;this.pan=[0,0];this.lines=[];this.arcs=[];this.ghosts=[];this.last=0;this.result=null;this.state=null;this.hour=12;this.dpr=1;
    new ResizeObserver(()=>this.resize()).observe(canvas);this.resize();
    canvas.addEventListener('pointerdown',e=>{this.drag={x:e.clientX,y:e.clientY,pan:[...this.pan],moved:false};canvas.setPointerCapture(e.pointerId);});
    canvas.addEventListener('pointermove',e=>{if(!this.drag)return;const dx=e.clientX-this.drag.x,dy=e.clientY-this.drag.y;if(Math.hypot(dx,dy)>4)this.drag.moved=true;
      if(this.drag.moved){this.pan=[this.drag.pan[0]+dx,this.drag.pan[1]+dy];this.drawBase();}});
    canvas.addEventListener('pointerup',e=>{if(this.drag&&!this.drag.moved){const r=canvas.getBoundingClientRect();this.hit([e.clientX-r.left,e.clientY-r.top]);}this.drag=null;});
    canvas.addEventListener('pointercancel',()=>this.drag=null);
    requestAnimationFrame(t=>this.animate(t));
  }
  resize(){const r=this.canvas.getBoundingClientRect();if(!r.width||!r.height)return;
    this.w=r.width;this.h=r.height;this.dpr=Math.min(2,window.devicePixelRatio||1);
    for(const c of [this.canvas,this.bg]){c.width=Math.round(this.w*this.dpr);c.height=Math.round(this.h*this.dpr);}
    this.drawBase();
  }
  set(state,result,h){this.state=state;this.result=result;this.hour=h;this.drawBase();}
  scaleBy(k){this.zoom=clamp(this.zoom*k,.7,5);this.drawBase();}
  reset(){this.zoom=1;this.pan=[0,0];this.drawBase();}
  project(lon,lat){const s=Math.min(this.w/(3.2*.80),this.h/2.95)*.95*this.zoom;
    return [this.w/2+(lon-127.0)*.80*s+this.pan[0],this.h/2-(lat-36.75)*s+this.pan[1]];}
  point(r){return this.project(...LOC[r]);}
  drawBase(){
    if(!this.w)return;const c=this.bctx,w=this.w,h=this.h;
    c.setTransform(this.dpr,0,0,this.dpr,0,0);c.clearRect(0,0,w,h);c.fillStyle='#101e2c';c.fillRect(0,0,w,h);
    c.strokeStyle='#1b3042';c.lineWidth=1;
    for(let x=0;x<w;x+=34){c.beginPath();c.moveTo(x,0);c.lineTo(x,h);c.stroke();}
    for(let y=0;y<h;y+=34){c.beginPath();c.moveTo(0,y);c.lineTo(w,y);c.stroke();}
    for(const poly of LAND){c.beginPath();poly.forEach(([lon,lat],i)=>{const [x,y]=this.project(lon,lat);i?c.lineTo(x,y):c.moveTo(x,y);});c.closePath();c.fillStyle='#1c3540';c.fill();c.strokeStyle='#3a5560';c.lineWidth=1.1;c.stroke();}
    this.lines=[];this.arcs=[];this.ghosts=[];
    const st=this.state,hr=this.result?.hours?.[this.hour],flows=hr?.flows||[];
    const baseScale=(st?.baseScale??50)/100,avail=(st?.availability??85)/100;
    const buses=GRID.buses;
    for(let i=0;i<GRID.edges.length;i++){
      const e=GRID.edges[i];if(e[2]!==0)continue;
      const a=buses[e[0]],b=buses[e[1]];if(!a||!b)continue;
      const p=this.project(a[4],a[3]),q=this.project(b[4],b[3]);if(dist(p,q)<.8||Math.max(p[0],q[0])<0||Math.min(p[0],q[0])>w||Math.max(p[1],q[1])<0||Math.min(p[1],q[1])>h)continue;
      const delta=flows.reduce((v,f)=>v+edgeSensitivity(e,f.a,f.b)*f.mw,0);
      const base=e[8]*baseScale,flow=base+delta,limit=Math.abs(base)+Math.max(0,e[7]-Math.abs(base))*((st?.lineOverrides?.[i]??(avail*100))/100);
      const load=limit>0?Math.abs(flow)/limit:0;
      let color='#536777',width=.7;
      if(Math.abs(delta)>.025){color=load>=.98?'#ff6578':load>=.8?'#f5a442':base>=0?'#55a7eb':'#55a7eb';width=e[4]>=345?1.9:1.05;}
      c.strokeStyle=color;c.globalAlpha=Math.abs(delta)>.025?.85:.5;c.lineWidth=width;
      c.beginPath();c.moveTo(...p);c.lineTo(...q);c.stroke();c.globalAlpha=1;
      this.lines.push({p,q,i,delta,flow,limit,load,color});
    }
    const selected=this.state?.routes||[];
    if(st&&st.mode==='precise')TYPES.forEach((t,i)=>{
      if(selected.some(r=>r.type===t.id&&r.origin===st.origin&&r.dest===st.dest&&r.enabled!==false))return;
      const a=this.point(st.origin),b=this.point(st.dest),mid=control(a,b,(i-2.5)*23);
      c.beginPath();c.moveTo(...a);c.quadraticCurveTo(...mid,...b);c.setLineDash([4,8]);
      c.strokeStyle=t.color;c.globalAlpha=.38;c.lineWidth=2;c.stroke();c.setLineDash([]);c.globalAlpha=1;
      this.ghosts.push({a,b,c:mid,t});
    });
    selected.forEach((r,j)=>{if(r.enabled===false)return;const t=TYPES.find(t=>t.id===r.type);if(!t)return;
      const a=this.point(r.origin),b=this.point(r.dest),k=(TYPES.indexOf(t)-2.5)*14+(j%3)*7,c0=control(a,b,k);
      const ri=this.result?.routes?.findIndex(v=>v.id===r.id)??-1;
      const input=ri>=0?(hr?.inputs?.[ri]||0):0,output=ri>=0?(hr?.outputs?.[ri]||0):0;
      const delay=Math.ceil(Number(r.delay)||0),prior=ri>=0?(this.result?.hours?.[Math.max(0,this.hour-delay)]?.inputs?.[ri]||0):0;
      const active=input>1e-5||output>1e-5||(delay>0&&prior>1e-5);
      c.beginPath();c.moveTo(...a);c.quadraticCurveTo(...c0,...b);c.setLineDash(active?[7,4]:[3,6]);c.strokeStyle=t.color;c.globalAlpha=active?1:.45;c.lineWidth=active?2.8:1.5;c.stroke();c.setLineDash([]);c.globalAlpha=1;
      this.arcs.push({a,b,c:c0,r,t,active,amount:Math.max(input,output),j});
    });
    for(let i=0;i<buses.length;i++){const b=buses[i];if(!PLANTS.has(i)&&this.zoom<1.8&&b[2]<345)continue;
      const p=this.project(b[4],b[3]);if(p[0]<0||p[0]>w||p[1]<0||p[1]>h)continue;
      c.fillStyle=PLANTS.has(i)?'#f6bc64':'#8298a8';c.beginPath();
      if(PLANTS.has(i)){c.moveTo(p[0],p[1]-4);c.lineTo(p[0]-4,p[1]+3);c.lineTo(p[0]+4,p[1]+3);c.closePath();}
      else c.arc(...p,1.8,0,Math.PI*2);c.fill();}
    this.corridor=null;
    if(st&&hr){
      const a=this.point(st.origin),b=this.point(st.dest),mid=control(a,b,-35);
      const flow=hr.flows.find(f=>f.a===st.origin&&f.b===st.dest)?.mw||0,cap=this.result?.cap??st.corridor;
      const constrained=cap<=0||flow>=cap*.98, color=constrained?'#ff6578':flow>=cap*.8?'#f5a442':'#55a7eb';
      c.beginPath();c.moveTo(...a);c.quadraticCurveTo(...mid,...b);c.setLineDash([5,5]);c.strokeStyle=color;c.lineWidth=2.5;c.stroke();c.setLineDash([]);
      this.corridor={a,b,c:mid,flow,cap,color};
    }
    this.moving=this.lines.filter(l=>Math.abs(l.delta)>.08).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)).slice(0,160);
    this.drawLabels(hr);
  }
  drawLabels(hr){const c=this.bctx,st=this.state;if(!st)return;
    for(const r of REGIONS){const p=this.point(r),d=hr?.regions?.[r];const selected=r===st.origin||r===st.dest;
      c.beginPath();c.arc(...p,selected?6:4,0,Math.PI*2);c.fillStyle=r===st.origin?'#42d39a':r===st.dest?'#ff6578':'#91a8ba';c.fill();c.strokeStyle='#0c1824';c.lineWidth=2;c.stroke();
      if(r===st.dest&&d?.new>0){c.fillStyle=(hr?.newMW||0)>0?'#56a8ff':'#536777';c.fillRect(p[0]-5,p[1]+9,10,8);c.strokeStyle='#a6bad0';c.lineWidth=1;c.strokeRect(p[0]-5,p[1]+9,10,8);}
      c.font=(selected?'700 12px ':'600 11px ')+'system-ui, sans-serif';const title=r+(r===st.origin?' · 출발':r===st.dest?' · 수요':'');
      const sub=r===st.origin&&d?'잉여 '+Math.round(d.surplus)+' MW':r===st.dest&&hr?'신규 '+Math.round(hr.newMW)+' / '+Math.round(d?.new||0)+' MW':'';
      const width=Math.max(c.measureText(title).width,c.measureText(sub).width)+14,height=sub?39:23;
      const left=r==='수도권'||r==='호남',dy=r==='강원'?-17:0;
      const x=clamp(left?p[0]-width-9:p[0]+9,4,this.w-width-4),y=clamp(p[1]-height/2+dy,4,this.h-height-4);
      c.fillStyle='#101c2bed';c.strokeStyle=selected?'#456174':'#2e4557';c.lineWidth=1;c.beginPath();c.roundRect(x,y,width,height,5);c.fill();c.stroke();
      c.fillStyle='#e2edf6';c.fillText(title,x+7,y+15);if(sub){c.font='11px system-ui';c.fillStyle=r===st.origin?'#70e0ad':'#ff9da7';c.fillText(sub,x+7,y+30);}
    }
  }
  animate(t){requestAnimationFrame(v=>this.animate(v));if(t-this.last<32||!this.w)return;this.last=t;
    const c=this.ctx;c.setTransform(this.dpr,0,0,this.dpr,0,0);c.clearRect(0,0,this.w,this.h);c.drawImage(this.bg,0,0,this.w,this.h);
    const moving=this.moving||[];
    for(let i=0;i<moving.length;i++){const l=moving[i],t0=(t*(.00014+Math.min(.0003,Math.abs(l.delta)*.000002))+i*.618)%1,u=l.delta>0?t0:1-t0;
      c.beginPath();c.arc(l.p[0]+(l.q[0]-l.p[0])*u,l.p[1]+(l.q[1]-l.p[1])*u,1.6,0,Math.PI*2);c.fillStyle=l.color==='#55a7eb'&&this.state?.origin==='호남'&&i%3===0?'#42d39a':l.color;c.fill();}
    for(const a of this.arcs){if(!a.active)continue;const count=clamp(Math.ceil(a.amount/10),1,5);
      for(let j=0;j<count;j++){const u=(t*(.00012+Math.min(.00025,a.amount*.000002))+j/count)%1,p=bez(a.a,a.c,a.b,u);
        c.fillStyle=a.t.color;c.strokeStyle='#102032';c.lineWidth=2;c.beginPath();c.arc(...p,5,0,Math.PI*2);c.fill();c.stroke();c.font='bold 8px system-ui';c.fillStyle='#102032';c.textAlign='center';c.fillText(a.t.icon,p[0],p[1]+3);c.textAlign='left';}}
    if(this.corridor?.flow>0){const a=this.corridor,count=clamp(Math.ceil(a.flow/12),1,7);
      for(let j=0;j<count;j++){const p=bez(a.a,a.c,a.b,(t*(.00016+Math.min(.0002,a.flow*.000002))+j/count)%1);
        c.beginPath();c.arc(...p,3.1,0,Math.PI*2);c.fillStyle='#67b7ff';c.fill();}}
  }
  hit(p){for(const r of REGIONS)if(dist(p,this.point(r))<19){this.cb.region?.(r);return;}
    let best=13,arc=null;for(const a of this.arcs)for(let k=1;k<20;k++){const d=dist(p,bez(a.a,a.c,a.b,k/20));if(d<best){best=d;arc=a;}}
    if(arc){this.cb.route?.(arc.r.id);return;}
    let ghost=null;best=9;for(const g of this.ghosts)for(let k=3;k<18;k++){const d=dist(p,bez(g.a,g.c,g.b,k/20));if(d<best){best=d;ghost=g;}}
    if(ghost){this.cb.tech?.(ghost.t.id);return;}
    if(this.corridor)for(let k=2;k<18;k++)if(dist(p,bez(this.corridor.a,this.corridor.c,this.corridor.b,k/20))<7){this.cb.corridor?.(this.corridor);return;}
    let bus=-1;best=4;GRID.buses.forEach((b,i)=>{const d=dist(p,this.project(b[4],b[3]));if(d<best){best=d;bus=i;}});if(bus>=0){this.cb.bus?.(bus,PLANTS.has(bus));return;}
    let line=null;best=7;for(const l of this.lines){const dx=l.q[0]-l.p[0],dy=l.q[1]-l.p[1],t=clamp(((p[0]-l.p[0])*dx+(p[1]-l.p[1])*dy)/(dx*dx+dy*dy||1),0,1),d=dist(p,[l.p[0]+dx*t,l.p[1]+dy*t]);if(d<best){best=d;line=l;}}
    if(line)this.cb.line?.(line.i,line);
  }
}
