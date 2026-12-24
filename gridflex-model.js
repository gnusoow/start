import {GRID} from './grid-data.js';
import {maximize} from './solver.js';

export const REGIONS=['호남','수도권','충청','영남','강원'];
const PT={호남:-1,수도권:0,충청:1,영남:2,강원:3};
const positive=v=>Math.max(0,Number(v)||0);
const pct=v=>Math.max(0,Math.min(100,Number(v)||0))/100;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const clean=v=>Math.abs(v)<1e-7?0:Math.max(0,v);
export const annuity=(rate,years)=>rate===0?years:(1-(1+rate)**-years)/rate;
export const TYPES=[
  {id:'compute',name:'디지털 연산',short:'연산',icon:'▣',color:'#a78bfa',group:'compute',description:'연산을 출발지에서 수행하고 결과 데이터를 전송합니다.'},
  {id:'industry',name:'산업 중간재',short:'중간재',icon:'▤',color:'#f59e0b',group:'industry',description:'분리 가능한 공정을 이전하고 중간재를 운송합니다.'},
  {id:'logistics',name:'물류 에너지',short:'물류',icon:'▰',color:'#38bdf8',group:null,description:'차량 배터리의 주행 소모와 도착 후 방전을 계산합니다.'},
  {id:'thermal',name:'열·냉열',short:'열',icon:'❄',color:'#2dd4bf',group:'thermal',description:'열에너지와 대체 전력을 COP로 환산합니다.'},
  {id:'swap',name:'지역 부하 교환',short:'부하',icon:'⇄',color:'#fb7185',group:'industry',description:'승인된 산업 부하를 이전하고 기존 계통 여유를 재배분합니다.'},
  {id:'battery',name:'유휴 배터리',short:'배터리',icon:'▥',color:'#84cc16',group:null,description:'충전·저장·방전 후 실제 송전 또는 운송으로 공급합니다.'}
];
export const PROCESSES=[
  {id:'eaf',name:'전기로 제강',unit:1.6/3.6},
  {id:'cement',name:'시멘트',unit:.1},
  {id:'aluminum',name:'알루미늄 제련',unit:15.18},
  {id:'custom',name:'직접 입력',unit:null}
];
export const FIELDS={
  compute:[['share','이전 가능 연산','%',80],['reuse','결과 재사용 확률','%',95],['pueSource','출발지 PUE','배',1.35],['pueDest','목적지 PUE','배',1.5],['gpuUtil','GPU 가동률','%',80],['precompute','사전 연산 가능 비율','%',80],['delay','사전 연산 시간','h',1],['latency','통신 지연','ms',50],['deadline','완료 기한','h',4],['variable','통신·운영비','원/MWh',15000],['newCost','신규 GPU 투자비','억원/MW',305]],
  industry:[['share','공정 분리 가능 비율','%',80],['quality','품질 유지율','%',97],['sourceUnit','출발지 전력 원단위','MWh/톤',1.6/3.6],['destUnit','목적지 전력 원단위','MWh/톤',1.6/3.6],['productDemand','실제 중간재 수요','톤/h',50],['delay','생산·운송 시간','h',3],['variable','물류·품질비','원/MWh',45000],['newCost','신규 공정 투자비','억원/MW',12]],
  logistics:[['vehicles','기존·신규 차량 수','대',250],['battery','차량당 배터리','MWh',0.5],['distance','차량당 편도 거리','km',150],['kWhKm','주행 에너지 원단위','kWh/km',.8],['reserve','도착 예비 SOC','%',15],['chargeEff','충전 효율','%',95],['dischargeEff','방전 효율','%',95],['delay','편도 운송시간','h',4],['variable','추가 물류·열화비','원/MWh',75000],['newCost','양방향 충전 투자비','억원/MW',8]],
  thermal:[['copSource','출발지 COP','배',3.2],['copDest','목적지 COP','배',3],['loss','시간당 열손실','%',2],['pump','보조전력 비율','%',5],['storage','열 저장 용량','MWhₜₕ',120],['mass','저장 물질 질량','톤',10000],['cp','비열','kJ/kg·K',4.18],['deltaT','온도 차','K',20],['latent','잠열','kJ/kg',0],['delay','저장·운송 시간','h',3],['variable','물류·운영비','원/MWh',35000],['newCost','신규 저장 투자비','억원/MW',7]],
  swap:[['share','이전 가능 산업 부하','%',70],['reliability','공급 신뢰도','%',95],['approved','제도 승인','%',100],['delay','공정 전환 시간','h',1],['variable','공정 이전비','원/MWh',15000],['compensation','기업 보상','원/MWh',40000],['newCost','신규 설비 투자비','억원/MW',10]],
  battery:[['storage','명목 저장 용량','MWh',100],['soh','배터리 건강도','%',85],['soc','사용 가능 SOC 범위','%',80],['chargeEff','충전 효율','%',95],['dischargeEff','방전 효율','%',95],['rate','최대 방전/충전 비율','%',100],['delay','운송 시간','h',3],['transport','운송 방식 1 / 계통 0','',0],['transportEff','운송 효율','%',95],['life','배터리 사용 가능 기간','년',15],['residual','최종 잔존가치','%',0],['bmsCost','BMS 비용','억원/MW',1],['pcsCost','PCS 비용','억원/MW',2],['variable','열화·운영비','원/MWh',30000],['newCost','배터리 설비 투자비','억원/MW',6]]
};
export function makeRoute(type,origin='호남',dest='수도권',cap=0){
  const t=TYPES.find(t=>t.id===type); if(!t) throw Error('알 수 없는 기술');
  return {id:Math.random().toString(36).slice(2,10),type,origin,dest,cap,maxCap:100,idle:20,idleUse:80,idleCost:1,om:0.03,enabled:true,...(type==='industry'?{process:'eaf'}:{}),...Object.fromEntries(FIELDS[type].map(f=>[f[0],f[3]]))};
}
export function defaultState(){
  return {preset:'poster',origin:'호남',dest:'수도권',days:200,start:11,duration:4,peakStart:11,peakHours:4,
    corridor:50,availability:85,baseScale:50,loss:2,budget:500,price:90,value:400,localCost:120,discount:6,years:10,
    objective:'npv',target:10,viewHour:12,mode:'precise',perspective:'business',routes:[],lineOverrides:{},
    shares:{compute:40,industry:40,thermal:20},gpuValueOn:0,gpuRevenue:4000,gpuNonPower:1000,gpuKw:1.275,gpuUtil:80,newPUE:1.4,curtailValue:0,dcShare:100,industryValue:250,
    regions:Object.fromEntries(REGIONS.map(r=>[r,{renew:r==='호남'?300:0,firm:0,local:r==='호남'?200:0,existing:r==='수도권'?49:0,new:r==='수도권'?30:0}]))};
}
export const SCENARIOS=[['poster','포스터 기준'],['surplus','호남 잉여 급증'],['demand','수도권 신규 수요 급증'],['delay','송전망 건설 지연'],['short','특정 시간 잉여'],['gpu','GPU 가격 하락'],['idle','유휴 산업설비 증가'],['fleet','물류 차량 증가'],['freight','물류비 상승'],['battery','배터리 가격 하락'],['reuse','유휴 배터리 증가'],['cooling','냉각 수요 급증'],['budget','예산 제한']];
export function scenarioState(id){
  const s=defaultState();s.preset=id;
  const add=(type,values)=>s.routes.push({...makeRoute(type,s.origin,s.dest,30),...values});
  if(id==='surplus'){s.regions['호남'].renew=500;s.duration=8;}
  if(id==='demand'){s.regions['수도권'].new=100;s.peakHours=8;}
  if(id==='delay'){s.corridor=20;s.availability=65;}
  if(id==='short'){s.duration=2;s.start=12;s.peakStart=12;s.peakHours=2;}
  if(id==='gpu')add('compute',{newCost:152.5});
  if(id==='idle')add('industry',{idle:80,idleUse:100});
  if(id==='fleet')add('logistics',{vehicles:1500,idle:60});
  if(id==='freight')add('industry',{variable:120000});
  if(id==='battery')add('battery',{newCost:2});
  if(id==='reuse')add('battery',{idle:80,idleUse:100,storage:500});
  if(id==='cooling'){s.regions['수도권'].existing=90;add('thermal',{storage:400});}
  if(id==='budget')s.budget=50;
  return s;
}
function within(h,start,length){return ((h-Math.floor(start)+48)%24)<clamp(Math.floor(length),0,24);}
function hourData(s,h){
  const active=within(h,s.start,s.duration), peak=within(h,s.peakStart,s.peakHours);
  const result={};
  for(const r of REGIONS){const v=s.regions[r]||{};
    // Outside the selected surplus window, renewable generation is limited to
    // local demand. Firm generation and local demand remain separately editable.
    const renewable=active?positive(v.renew):Math.min(positive(v.renew),Math.max(0,positive(v.local)-positive(v.firm)));
    const gen=renewable+positive(v.firm), local=positive(v.local);
    result[r]={gen,local,surplus:Math.max(0,gen-local),localShortfall:Math.max(0,local-gen),existing:positive(v.existing),new:peak?positive(v.new):0};
  }
  return result;
}
function sensitivity(e,r){return PT[r]===-1?0:(e[9+PT[r]]||0);}
export function edgeSensitivity(e,a,b){return sensitivity(e,b)-sensitivity(e,a);}
function edgeLimit(e,i,s){const availability=pct(s.lineOverrides?.[i]??s.availability);const base=e[8]*pct(s.baseScale);return Math.abs(base)+Math.max(0,e[7]+positive(s.lineUpgrades?.[i])-Math.abs(base))*availability;}
export function lineSnapshot(i,flows,s){
  const e=GRID.edges[i],base=e[8]*pct(s.baseScale),rating=e[7]+positive(s.lineUpgrades?.[i]);
  const flow=base+flows.reduce((a,p)=>a+edgeSensitivity(e,p.a,p.b)*p.mw,0);
  return {i,name:e[3],base,flow,rating,limit:edgeLimit(e,i,s),load:rating>0?Math.abs(flow)/rating:0};
}
export function criticalLines(flows,s){
  return GRID.edges.map((e,i)=>({i,weight:Math.abs(edgeSensitivity(e,s.origin,s.dest))}))
    .filter(v=>v.weight>1e-5).map(v=>lineSnapshot(v.i,flows,s))
    .sort((a,b)=>b.load-a.load).slice(0,5);
}
export function pairHeadroom(a,b,s){
  if(a===b)return {mw:0,index:-1};
  let mw=Infinity,index=-1;
  GRID.edges.forEach((e,i)=>{const k=edgeSensitivity(e,a,b),f=e[8]*pct(s.baseScale),lim=edgeLimit(e,i,s);
    const v=k>1e-10?(lim-f)/k:k< -1e-10?(-lim-f)/k:Infinity;
    if(v<mw){mw=Math.max(0,v);index=i;}
  });
  return {mw:Number.isFinite(mw)?mw:0,index};
}
export function technology(r){
  const delay=Math.max(0,Math.ceil(positive(r.delay)));let factor=0,source=1,max=Infinity,direct=false,group=TYPES.find(t=>t.id===r.type)?.group;
  switch(r.type){
    case 'compute':factor=r.pueSource>0?positive(r.pueDest)/r.pueSource*pct(r.share)*pct(r.reuse)*pct(r.gpuUtil??100):0;if(positive(r.latency)/3600000>positive(r.deadline))factor=0;break;
    case 'industry':factor=r.sourceUnit>0?positive(r.destUnit)/r.sourceUnit*pct(r.share)*pct(r.quality):0;break;
    case 'logistics':{direct=true;const bat=positive(r.battery),trip=Math.max(1,2*delay);
      const drive=positive(r.distance)*positive(r.kWhKm)/1000;
      max=positive(r.vehicles)*bat/trip;factor=bat>0?Math.max(0,bat*(1-pct(r.reserve))-drive)/bat*pct(r.chargeEff)*pct(r.dischargeEff):0;break;}
    case 'thermal':factor=positive(r.copDest)>0?Math.max(0,positive(r.copSource)*((1-pct(r.loss))**delay)/r.copDest-pct(r.pump)):0;
      {const material=positive(r.mass)*1000*(positive(r.cp)*positive(r.deltaT)+positive(r.latent))/3600000;
      if(delay>0&&positive(r.copSource)>0)max=Math.min(positive(r.storage),material)/(positive(r.copSource)*delay);}break;
    case 'swap':factor=pct(r.share)*pct(r.reliability)*pct(r.approved);break;
    case 'battery':direct=!!Number(r.transport);factor=direct?pct(r.transportEff):1;break;
  }
  return {factor:positive(factor),source,max,delay,direct,group};
}

// Sparse LP builder. The simplex receives dense rows only at solve time.
class LP{
  constructor(){this.cost=[];this.rows=[];}
  variable(cost=0){this.cost.push(cost);return this.cost.length-1;}
  le(terms,b){const row=new Map();for(const [i,v] of terms)if(i!=null&&Math.abs(v)>1e-12)row.set(i,(row.get(i)||0)+v);this.rows.push([row,b]);}
  eq(terms,b){this.le(terms,b);this.le(terms.map(([i,v])=>[i,-v]),-b);}
  solve(){const n=this.cost.length;const A=this.rows.map(([m])=>{const a=new Float64Array(n);for(const [i,v] of m)a[i]=v;return a;});return maximize(A,this.rows.map(r=>r[1]),this.cost);}
}
const MONEY=1e-8, KWH=1000;
function unitCost(v){return positive(v)*KWH*MONEY;}
function variableCost(v){return positive(v)*MONEY;}
function routeRate(r,s){return positive(r.variable)+(r.type==='swap'&&s.perspective!=='social'?positive(r.compensation):0);}
export function capitalRate(r,idle=false){
  return positive(idle?r.idleCost:r.newCost)+(r.type==='battery'?positive(r.bmsCost)+positive(r.pcsCost):0);
}
function lifecycleFactor(r,s){
  if(r.type!=='battery')return 1;
  const years=clamp(Math.round(positive(s.years)),1,50),life=Math.max(1,Math.round(positive(r.life))),rate=pct(s.discount);
  let factor=1;for(let y=life;y<years;y+=life)factor+=(1+rate)**-y;
  return factor-pct(r.residual)*(1+rate)**-years;
}
export function effectiveValue(s){
  const denominator=positive(s.gpuKw)*positive(s.newPUE);
  const dc=Number(s.gpuValueOn)?(denominator>0?Math.max(0,positive(s.gpuRevenue)-positive(s.gpuNonPower))*pct(s.gpuUtil)/denominator:0):positive(s.value);
  const share=pct(s.dcShare??100);return dc*share+positive(s.industryValue)*(1-share);
}
function routeInvestment(r,cap){const idle=Math.min(positive(cap),positive(r.idle)*pct(r.idleUse));return {idle,new:Math.max(0,cap-idle),cost:idle*capitalRate(r,true)+Math.max(0,cap-idle)*capitalRate(r)};}
function prep(s){
  if(!REGIONS.includes(s.origin)||!REGIONS.includes(s.dest)||s.origin===s.dest)throw Error('서로 다른 출발지와 목적지를 선택하세요.');
  const routes=(s.routes||[]).filter(r=>r.enabled!==false&&TYPES.some(t=>t.id===r.type)&&REGIONS.includes(r.origin)&&REGIONS.includes(r.dest)&&r.origin!==r.dest);
  const H=Array.from({length:24},(_,h)=>hourData(s,h));
  const pair=pairHeadroom(s.origin,s.dest,s),eta=1-pct(s.loss),cap=Math.min(positive(s.corridor),pair.mw);
  const base=H.map(d=>{const p=Math.min(d[s.origin].surplus,cap,eta>0?(d[s.dest].existing+d[s.dest].new)/eta:0);
    const served=Math.min(d[s.dest].existing,p*eta),newServed=Math.min(d[s.dest].new,Math.max(0,p*eta-served));
    return {p,served,newServed};});
  return {routes,H,pair,eta,cap,base};
}
export function simulate(s,{optimize=false,candidates=null}={}){
  const state={...s,routes:candidates??s.routes};const {routes,H,pair,eta,cap,base}=prep(state);
  const days=positive(s.days),years=clamp(Math.round(positive(s.years)),1,50),discount=pct(s.discount),af=annuity(discount,years);
  const objective=optimize?s.objective:'npv',lp=new LP(),stats=[],routeVars=[],pairs=[];
  const addPair=(a,b)=>{if(a===b)return null;let p=pairs.find(p=>p.a===a&&p.b===b);if(!p){p={a,b,head:pairHeadroom(a,b,s).mw,vars:[]};if(a===s.origin&&b===s.dest)p.head=Math.min(p.head,positive(s.corridor));pairs.push(p);}return p;};
  addPair(s.origin,s.dest);
  for(const a of REGIONS)if(positive(s.regions[a]?.renew)+positive(s.regions[a]?.firm)>positive(s.regions[a]?.local))
    for(const b of REGIONS)if(a!==b&&(b===s.dest||positive(s.regions[b]?.existing)>0)&&positive(s.regions[b]?.new)>0)addPair(a,b);
  for(const r of routes)if(r.type==='battery'&&!Number(r.transport))addPair(r.origin,r.dest);
  const opWeight=days*(objective==='npv'?af:1),moneyWeight=objective==='npv'?1:objective==='annual'?0:0;
  const economic=['npv','annual'].includes(objective);
  const valueCoeff=unitCost(effectiveValue(s))*opWeight,sourceCoeff=unitCost(s.price)*opWeight,localCoeff=unitCost(s.localCost)*opWeight;
  const capacity=[];
  for(const r of routes){
    let ci=null,cn=null,installed=positive(r.cap);
    if(optimize){const max=Math.min(positive(r.maxCap??Math.max(100,installed)),technology(r).max,10000),idleMax=Math.min(max,positive(r.idle)*pct(r.idleUse));
      ci=lp.variable((economic?-capitalRate(r,true)*moneyWeight*lifecycleFactor(r,s)-positive(r.om)*(objective==='npv'?af:objective==='annual'?1:0):0)-1e-7*capitalRate(r,true));
      cn=lp.variable((economic?-capitalRate(r)*moneyWeight*lifecycleFactor(r,s)-positive(r.om)*(objective==='npv'?af:objective==='annual'?1:0):0)-1e-7*capitalRate(r));
      lp.le([[ci,1]],idleMax);lp.le([[ci,1],[cn,1]],max);
    }
    capacity.push({r,ci,cn,installed,tech:technology(r)});
  }
  if(optimize){const terms=capacity.flatMap(({r,ci,cn})=>[[ci,capitalRate(r,true)],[cn,capitalRate(r)]]);lp.le(terms,positive(s.budget));
    // Existing idle assets cannot be allocated to multiple routes of one type at the same origin.
    for(const t of TYPES)for(const origin of REGIONS){const list=capacity.filter(v=>v.r.type===t.id&&v.r.origin===origin);
      if(list.length>1)lp.le(list.map(v=>[v.ci,1]),Math.max(...list.map(v=>positive(v.r.idle)*pct(v.r.idleUse))));}
  }
  for(let h=0;h<24;h++){
    const d=H[h],rec={p:[],x:[],pre:[],y:[],local:{},new:{},soc:[]};
    const wasteCoeff=unitCost(s.curtailValue)*opWeight;
    for(const p of pairs){const i=lp.variable(economic?-sourceCoeff+wasteCoeff:objective==='surplus'&&p.a===s.origin?days:0);
      p.vars.push(i);rec.p.push(i);lp.le([[i,1]],p.head);}
    for(const r of REGIONS){
      // Existing demand is served by the baseline import and a residual local
      // generation block. That block can be displaced but cannot grow.
      const local=r===s.dest?Math.max(0,d[r].existing-base[h].served):d[r].existing;
      const l=lp.variable(economic?-localCoeff:0);rec.local[r]=l;lp.le([[l,1]],local);
      const n=lp.variable(economic?valueCoeff:objective==='new'?days:0);rec.new[r]=n;
      const maxNew=r===s.dest?d[r].new:0;lp.le([[n,1]],maxNew);
      const minNew=r===s.dest?base[h].newServed:0;if(minNew>0)lp.le([[n,-1]],-minNew);
    }
    for(const v of capacity){const i=lp.variable(economic?-(v.r.type==='battery'?0:variableCost(routeRate(v.r,s))*opWeight)-sourceCoeff+wasteCoeff:objective==='surplus'&&v.r.origin===s.origin?days:0);
      rec.x.push(i);let y=null,soc=null,pre=null;
      if(v.r.type==='battery'){
        y=lp.variable(economic?-variableCost(routeRate(v.r,s))*opWeight+(!Number(v.r.transport)?sourceCoeff-wasteCoeff:0):objective==='surplus'&&v.r.origin===s.origin&&!Number(v.r.transport)?-days:0);soc=lp.variable();
      }
      rec.pre.push(pre);rec.y.push(y);rec.soc.push(soc);
      const limit=Math.min(v.tech.max,positive(v.installed));
      if(optimize)lp.le([[i,1],[v.ci,-1],[v.cn,-1]],0);else lp.le([[i,1]],limit);
      if(optimize&&Number.isFinite(v.tech.max))lp.le([[i,1]],v.tech.max);
      if(!v.tech.factor||!v.r.enabled&&v.r.enabled===false)lp.le([[i,1]],0);
      if(v.r.type==='compute'){
        pre=lp.variable();rec.pre[rec.pre.length-1]=pre;
        lp.le([[pre,1],[i,-pct(v.r.precompute)]],0);
        if(h+v.tech.delay>=24||v.tech.delay>positive(v.r.deadline))lp.le([[pre,1]],0);
      }else if(v.r.type!=='battery'&&h+v.tech.delay>=24)lp.le([[i,1]],0);
      if(y!=null){
        if(optimize)lp.le([[y,1],[v.ci,-pct(v.r.rate)],[v.cn,-pct(v.r.rate)]],0);
        else lp.le([[y,1]],positive(v.installed)*pct(v.r.rate));
        const etaC=pct(v.r.chargeEff),etaD=pct(v.r.dischargeEff);
        if(!etaC||!etaD){lp.le([[i,1]],0);lp.le([[y,1]],0);}
        const previous=h?stats[h-1].soc[capacity.indexOf(v)]:null;
        const terms=[[soc,1],[i,-etaC],[y,etaD?1/etaD:0]];if(previous!=null)terms.push([previous,-1]);lp.eq(terms,0);
        lp.le([[soc,1]],positive(v.r.storage)*pct(v.r.soh)*pct(v.r.soc));
        lp.le([[y,etaD?1/etaD:0],...(previous==null?[]:[[previous,-1]])],0);
        if(h===23)lp.le([[soc,1]],0);
        if(Number(v.r.transport)&&h+v.tech.delay>=24)lp.le([[y,1]],0);
      }
    }
    stats.push(rec);
  }
  function outputTerms(j,h){
    const v=capacity[j],t=v.tech;
    if(v.r.type==='compute'){
      const terms=[[stats[h].x[j],t.factor],[stats[h].pre[j],-t.factor]];
      if(h>=t.delay)terms.push([stats[h-t.delay].pre[j],t.factor]);return terms;
    }
    if(h<t.delay)return [];
    if(v.r.type==='battery')return Number(v.r.transport)?[[stats[h-t.delay].y[j],t.factor]]:[];
    return [[stats[h-t.delay].x[j],t.factor]];
  }
  for(let h=0;h<24;h++){
    const rec=stats[h];
    for(const r of REGIONS){
      const supply=[];
      pairs.forEach(p=>{if(p.a===r)supply.push([p.vars[h],1]);});
      capacity.forEach((v,j)=>{if(v.r.origin===r){supply.push([rec.x[j],1]);if(v.r.type==='battery'&&!Number(v.r.transport))supply.push([rec.y[j],-1]);}});
      lp.le(supply,H[h][r].surplus);
      const balance=[[rec.local[r],1],[rec.new[r],-1]];
      pairs.forEach(p=>{if(p.b===r)balance.push([p.vars[h],eta]);});
      capacity.forEach((v,j)=>{if(v.r.dest===r)balance.push(...outputTerms(j,h));});
      const required=H[h][r].existing;
      lp.eq(balance,required);
      capacity.forEach((v,j)=>{if(v.r.dest===r&&v.r.type==='industry')
        lp.le(outputTerms(j,h),positive(v.r.productDemand)*positive(v.r.destUnit));});
      for(const process of new Set(capacity.filter(v=>v.r.dest===r&&v.r.type==='industry').map(v=>v.r.process||'custom'))){
        const list=capacity.map((v,j)=>({v,j})).filter(({v})=>v.r.dest===r&&v.r.type==='industry'&&(v.r.process||'custom')===process);
        if(list.length>1)lp.le(list.flatMap(({j})=>outputTerms(j,h)),Math.max(...list.map(({v})=>positive(v.r.productDemand)*positive(v.r.destUnit))));
      }
      for(const group of ['compute','industry','thermal']){
        const terms=[];capacity.forEach((v,j)=>{if(v.r.dest===r&&v.tech.group===group)terms.push(...outputTerms(j,h));});
        if(terms.length){const share=pct(s.shares?.[group]??{compute:40,industry:40,thermal:20}[group]);const existing=H[h][r].existing;
          lp.le(terms,existing*share);}
      }
      const shifted=[];capacity.forEach((v,j)=>{if(v.r.dest===r&&v.tech.group)shifted.push(...outputTerms(j,h));});
      if(shifted.length)lp.le(shifted,H[h][r].existing);
    }
  }
  if(optimize&&objective==='target'){
    const terms=stats.map(rec=>[rec.new[s.dest],-days/1000]);
    lp.le(terms,-positive(s.target)-base.reduce((a,v)=>a+v.newServed*days/1000,0));
    capacity.forEach(v=>{lp.cost[v.ci]-=capitalRate(v.r,true);lp.cost[v.cn]-=capitalRate(v.r);});
  }
  if(optimize&&objective==='congestion'){
    // Monitor the 16 most sensitive branches on the selected corridor. The
    // complete network thermal limits are still enforced below.
    const monitored=GRID.edges.map((e,i)=>({e,i,score:Math.abs(edgeSensitivity(e,s.origin,s.dest))/Math.max(1,e[7])})).sort((a,b)=>b.score-a.score).slice(0,16);
    for(let h=0;h<24;h++){const z=lp.variable(-days);
      for(const {e,i} of monitored){const f=e[8]*pct(s.baseScale),rating=Math.max(1,e[7]);
        const flow=pairs.map(p=>[p.vars[h],edgeSensitivity(e,p.a,p.b)]);
        lp.le([...flow,[z,-rating]],.8*rating-f);lp.le([...flow.map(([v,k])=>[v,-k]),[z,-rating]],.8*rating+f);
      }
    }
  }
  let sol,added=new Set(),iterations=0;
  for(;iterations<15;iterations++){
    sol=lp.solve();if(sol.status!=='optimal')return {status:sol.status,message:'현재 조건과 목표를 동시에 만족하는 해가 없습니다.'};
    let violations=0;
    for(let h=0;h<24;h++){
      const flows=pairs.map(p=>sol.x[p.vars[h]]||0);if(!flows.some(v=>v>1e-7))continue;
      const bad=[];
      GRID.edges.forEach((e,i)=>{const f=e[8]*pct(s.baseScale)+pairs.reduce((a,p,j)=>a+edgeSensitivity(e,p.a,p.b)*flows[j],0);
        const limit=edgeLimit(e,i,s),excess=Math.abs(f)-limit;if(excess>1e-5&&!added.has(h+':'+i))bad.push({i,e,excess,limit});});
      bad.sort((a,b)=>b.excess-a.excess);
      for(const {i,e,limit} of bad.slice(0,8)){const flow=pairs.map(p=>[p.vars[h],edgeSensitivity(e,p.a,p.b)]),f=e[8]*pct(s.baseScale);
        lp.le(flow,limit-f);lp.le(flow.map(([v,k])=>[v,-k]),limit+f);added.add(h+':'+i);violations++;}
    }
    if(!violations)break;
  }
  if(iterations===15)return {status:'limit',message:'선로 제약 반복 한도에 도달했습니다. 결과를 적용하지 않았습니다.'};
  const x=sol.x,installed=capacity.map(v=>{const cap=optimize?clean(x[v.ci]+x[v.cn]):v.installed;
    const inv=optimize?{idle:clean(x[v.ci]),new:clean(x[v.cn]),cost:clean(x[v.ci])*capitalRate(v.r,true)+clean(x[v.cn])*capitalRate(v.r)}:routeInvestment(v.r,cap);
    return {...v.r,cap,idleBuilt:inv.idle,newBuilt:inv.new,cost:inv.cost,
      ...(optimize?{idleUse:positive(v.r.idle)>0?100*inv.idle/positive(v.r.idle):0}:{} )};});
  const hours=[];let annualNew=0,annualBaseNew=0,annualShift=0,annualInput=0,annualWaste=0,annualLoss=0,annualCost=0,annualValue=0;
  const routeStats=capacity.map(()=>({input:0,delivered:0,shift:0,cost:0,output:0}));
  for(let h=0;h<24;h++){
    const rec=stats[h],flow=pairs.map(p=>({a:p.a,b:p.b,mw:clean(x[p.vars[h]])})).filter(p=>p.mw>1e-7);
    const inputs=capacity.map((v,j)=>clean(x[rec.x[j]])),outputs=capacity.map((v,j)=>{
      if(v.r.type==='compute'){const pre=clean(x[rec.pre[j]]),k=h-v.tech.delay;
        return Math.max(0,inputs[j]-pre+(k>=0?clean(x[stats[k].pre[j]]):0))*v.tech.factor;}
      const k=h-v.tech.delay;if(k<0)return 0;
      if(v.r.type==='battery')return Number(v.r.transport)?clean(x[stats[k].y[j]])*v.tech.factor:0;
      return clean(x[stats[k].x[j]])*v.tech.factor;
    });
    const charge=capacity.map((v,j)=>v.r.type==='battery'?inputs[j]:0),discharge=capacity.map((v,j)=>v.r.type==='battery'?clean(x[rec.y[j]]):0);
    const shifted=outputs.reduce((a,v,j)=>a+(capacity[j].tech.group?v:0),0);
    const used=Object.values(H[h]).reduce((a,v)=>a+v.surplus,0);
    const usedOrigin=flow.filter(p=>p.a===s.origin).reduce((a,p)=>a+p.mw,0)+inputs.reduce((a,v,j)=>a+(capacity[j].r.origin===s.origin?v:0),0)-discharge.reduce((a,v,j)=>a+(capacity[j].r.origin===s.origin&&!Number(capacity[j].r.transport)?v:0),0);
    const waste=Math.max(0,used-usedOrigin); // Other sources are accounted for below.
    const allOut=flow.reduce((a,p)=>a+p.mw,0)+inputs.reduce((a,v)=>a+v,0)-discharge.reduce((a,v,j)=>a+(!Number(capacity[j].r.transport)?v:0),0);
    const curtailed=Math.max(0,used-allOut),loss=flow.reduce((a,p)=>a+p.mw*(1-eta),0);
    const newMW=clean(x[rec.new[s.dest]]),localCost=REGIONS.reduce((a,r)=>a+clean(x[rec.local[r]]),0)*unitCost(s.localCost);
    const variable=inputs.reduce((a,v,j)=>a+(capacity[j].r.type==='battery'?0:v*variableCost(routeRate(capacity[j].r,s))),0)+discharge.reduce((a,v,j)=>a+v*variableCost(routeRate(capacity[j].r,s)),0);
    const source=flow.reduce((a,p)=>a+p.mw,0)+inputs.reduce((a,v)=>a+v,0)-discharge.reduce((a,v,j)=>a+(!Number(capacity[j].r.transport)?v:0),0);
    const cost=source*unitCost(s.price)+localCost+variable;
    const val=newMW*unitCost(effectiveValue(s));
    annualNew+=newMW*days;annualBaseNew+=base[h].newServed*days;annualShift+=shifted*days;
    annualInput+=Math.max(0,used-curtailed)*days;annualWaste+=curtailed*days;annualLoss+=loss*days;annualCost+=cost*days;annualValue+=val*days;
    capacity.forEach((v,j)=>{routeStats[j].input+=inputs[j]*days;routeStats[j].delivered+=(v.r.type==='battery'&&!Number(v.r.transport)?discharge[j]:outputs[j])*days;
      routeStats[j].shift+=(v.tech.group?outputs[j]:0)*days;routeStats[j].cost+=(v.r.type==='battery'?discharge[j]:inputs[j])*variableCost(routeRate(v.r,s))*days;});
    const sourceUse=Object.fromEntries(REGIONS.map(r=>[r,Math.max(0,flow.filter(p=>p.a===r).reduce((a,p)=>a+p.mw,0)+inputs.reduce((a,v,j)=>a+(capacity[j].r.origin===r?v:0),0)-discharge.reduce((a,v,j)=>a+(capacity[j].r.origin===r&&!Number(capacity[j].r.transport)?v:0),0))]));
    hours.push({h,regions:H[h],base:base[h],flows:flow,inputs,outputs,charge,discharge,sourceUse,localSupply:Object.fromEntries(REGIONS.map(r=>[r,clean(x[rec.local[r]])])),soc:rec.soc.map(v=>v==null?0:clean(x[v])),shifted,newMW,curtailed,loss,usedOrigin:Math.max(0,usedOrigin),
      existingReplaced:shifted,relief:base[h].p-(flow.find(p=>p.a===s.origin&&p.b===s.dest)?.mw||0)});
  }
  // Baseline operating cost on the same scope and representative days.
  let baseCost=0;for(let h=0;h<24;h++){
    const local=REGIONS.reduce((a,r)=>a+(r===s.dest?Math.max(0,H[h][r].existing-base[h].served):H[h][r].existing),0);
    baseCost+=(base[h].p*unitCost(s.price)+local*unitCost(s.localCost))*days;
  }
  const capex=installed.reduce((a,r)=>a+r.cost,0),om=installed.reduce((a,r)=>a+positive(r.cap)*positive(r.om),0);
  const lifecycleAdjustment=installed.reduce((a,r)=>a+r.cost*(lifecycleFactor(r,s)-1),0);
  const baseWaste=H.reduce((a,d,h)=>a+(REGIONS.reduce((n,r)=>n+d[r].surplus,0)-base[h].p)*days,0);
  const incrementalNew=Math.max(0,annualNew-annualBaseNew),newValue=incrementalNew*unitCost(effectiveValue(s)),curtailValue=(baseWaste-annualWaste)*unitCost(s.curtailValue);
  const value=newValue+curtailValue,operating=annualCost-baseCost+om;
  const net=value-operating,npv=-capex-lifecycleAdjustment+net*af,bcr=capex+lifecycleAdjustment+operating*af>0&&value>=0?value*af/(capex+lifecycleAdjustment+operating*af):null;
  const lifecycleRatio=capex>0?(capex+lifecycleAdjustment)/capex:1;
  const peakNew=Math.max(0,...hours.map(h=>Math.max(0,h.newMW-h.base.newServed)));
  const warnings=[];if(capex>positive(s.budget)+1e-6)warnings.push('총 투자 예산 초과');
  installed.forEach((r,j)=>{if(r.cap>capacity[j].tech.max+1e-6)warnings.push(TYPES.find(t=>t.id===r.type).name+' 구축 규모는 실행 불가능합니다. 운영량을 물리 상한으로 제한했습니다.');
    if(r.type==='swap'&&pct(r.approved)<1)warnings.push('지역 부하 교환은 승인된 비율만 실행됩니다.');});
  const availableHours=positive(s.duration)*days,margin=value-(operating-om);
  return {status:'optimal',hours,routes:installed,routeStats,pair,cap,base,capex,lifecycleAdjustment,om,operating,value,net,npv,
    annualCostTotal:annualCost,baselineCost:baseCost,annualNewTotal:annualNew,baseWaste,newValue,curtailValue,bcr:Number.isFinite(bcr)?bcr:null,
    roi:capex>0?(net*years-capex-lifecycleAdjustment)/capex*100:null,payback:net>0?capex/net:null,peakNew,
    costPerMW:peakNew>0?capex/peakNew:null,costPerMWh:annualShift>0?((operating+(capex+lifecycleAdjustment)/af)*1e8)/annualShift:null,
    annualNew:incrementalNew,annualShift,annualInput,annualWaste,annualLoss,warnings,iterations:iterations+1,
    breakEven:{maxCapex:Math.max(0,net*af/lifecycleRatio),maxOpex:Math.max(0,value-(operating-om)-(capex+lifecycleAdjustment)/af),
      minHours:margin>0?((capex+lifecycleAdjustment)/af+om)*availableHours/margin:null}};
}
export function recommend(s){
  const candidates=TYPES.map(t=>{const prior=s.routes.find(r=>r.type===t.id&&r.origin===s.origin&&r.dest===s.dest);
    return {...(prior||makeRoute(t.id,s.origin,s.dest)),enabled:true,maxCap:prior?.maxCap??100};});
  for(const r of s.routes)if(r.enabled!==false&&!candidates.some(v=>v.id===r.id))candidates.push({...r});
  return simulate(s,{optimize:true,candidates});
}
export function evaluateRoutes(s){
  return s.routes.filter(r=>r.enabled!==false).map(route=>{
    const r=simulate({...s,routes:[route]}),af=annuity(pct(s.discount),clamp(Math.round(positive(s.years)),1,50));
    if(r.status!=='optimal')return {id:route.id,error:r.message};
    const diff=capitalRate(route)-capitalRate(route,true);
    const need=diff>0?Math.max(0,(positive(route.cap)*capitalRate(route)-r.breakEven.maxCapex)/diff):null;
    return {id:route.id,npv:r.npv,capex:r.capex,net:r.net,maxCapex:r.breakEven.maxCapex,maxOpex:r.breakEven.maxOpex,
      minHours:r.breakEven.minHours,minIdle:need,requiredIdleFeasible:need==null?null:need<=positive(route.idle)*pct(route.idleUse)+1e-7};
  });
}
export function poster(s){
  const mw=positive(s.surplus??100),hours=positive(s.hours??4),days=positive(s.days??200),yearHours=hours*days;
  const available=mw*yearHours/1000,used=Math.min(available,(positive(s.compute??30)+positive(s.industry??20))*yearHours/1000);
  const newMW=Math.min(positive(s.newMW??30),yearHours>0?used*1000/yearHours:0),newGWh=newMW*yearHours/1000;
  const value=newGWh*1e6*positive(s.value??400)/1e8,opex=positive(s.opex??25),capex=positive(s.capex??200);
  const net=value-opex,af=annuity(pct(s.discount??6),clamp(Math.round(positive(s.years??10)),1,50));
  return {available,used,newGWh,newMW,value,net,npv:net*af-capex,payback:net>0?capex/net:null,capex,opex,roi:capex>0?(net*(s.years??10)-capex)/capex*100:null,bcr:capex+opex*af>0?value*af/(capex+opex*af):null};
}
