import { REGIONS, validateModel, optimizeNetwork } from './network-engine.js';
import { LAND } from './land.js';
import { VALUE_PRESETS, FUEL_PRESETS } from './network-economics.js';
import { flowParts } from './network-flow-view.js';
import { ANNUAL_DEMAND, rankRegions, dispatchPriority } from './network-priority.js';

const $=id=>document.getElementById(id);
const fmt=(n,d=1)=>Number.isFinite(n)?n.toLocaleString('ko-KR',{maximumFractionDigits:d}):'—';
const mw=n=>fmt(n)+' MW';
const money=n=>Math.abs(n)>=1e8?fmt(n/1e8,2)+' 억 원':fmt(n,0)+' 원';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const defaults={surplus:2500,congestion:20,d0:0,d1:0,d2:0,d3:0,hours:4,capShare:100,demandWeight:65,price:123.65,premium:0,cost:0,variableOM:0,fee:0,fixed:0,tarGen:1.92,tarCap:2.44,tarOther:1.42};
let model=null,result=null,overrides={},selected=-1,enabled=true,page=0,filtered=[],frame=0,scheduled=0;
let priority=[],focusIndex=0;
let zoom=1,panX=0,panY=0,drag=null,view=null,baseCanvas=document.createElement('canvas'),particles=[],visuals=[];
const flowColors={metro:'#e22d42',other:'#008c9a',total:'#28799a'};
const canvas=$('map'),ctx=canvas.getContext('2d');
const read=id=>{const v=Number($(id).value);return Number.isFinite(v)?Math.max(0,v):0;};
function scenario(){return {surplus:read('surplus'),congestion:read('congestion'),
  demands:REGIONS.map((_,i)=>read('d'+i)),hours:read('hours'),price:read('price'),
  priorityWeights:REGIONS.map((_,i)=>priority.find(p=>p.index===i)?.score??0),
  priorityValue:$('priorityOn').checked?read('priorityValue'):0,
  premium:read('premium'),cost:read('cost')+read('variableOM'),fee:read('fee'),fixed:read('fixed'),
  peak:$('peak').checked,tariffOn:$('tariffOn').checked,tarGen:read('tarGen'),
  tarCap:read('tarCap'),tarOther:read('tarOther')};}
function row(label,value,total=false){return '<div class="result-row'+(total?' total':'')+'"><span>'+esc(label)+'</span><b>'+esc(value)+'</b></div>';}
function schedule(){if(!scheduled)scheduled=requestAnimationFrame(()=>{scheduled=0;calculate();});}
function priorityOptions(){
  const year=Number($('eventYear').value), valid=Number.isInteger(year)&&year>=1900&&year<=2100;
  return {weight:read('demandWeight')/100,
    useObserved:$('useObserved').checked&&valid&&!!$('eventSource').value.trim(),
    days:valid?(new Date(year,1,29).getMonth()===1?366:365):365,
    counts:REGIONS.map((_,i)=>{const v=$('event'+i).value;return v===''?NaN:Number(v);})};
}
$('priority-rows').innerHTML=REGIONS.map((r,i)=>'<tr id="priority-row'+i+'"><td>'+r+
  '</td><td id="annual'+i+'"></td><td id="gap'+i+'"></td><td id="stress'+i+'"></td><td><input class="event-input" id="event'+i+
  '" type="number" min="0" max="366" step="1" placeholder="일" aria-label="'+r+' 혼잡 발생일"></td><td id="score'+i+'"></td><td id="arrival'+i+'"></td></tr>').join('');
function renderPriority(){
  const opts=priorityOptions();
  REGIONS.forEach((r,i)=>{
    const p=priority.find(x=>x.index===i), s=model.regionalStress?.[r];
    $('priority-row'+i).classList.toggle('priority-active',i===focusIndex);
    $('annual'+i).textContent=fmt(ANNUAL_DEMAND[r],1);
    $('gap'+i).textContent=fmt(p?.importProxy??0,1);
    $('stress'+i).textContent=s?.lines?fmt(100*s.high/s.lines)+'%':'자료 없음';
    $('score'+i).textContent=p?(priority.indexOf(p)+1)+'위 · '+fmt(100*p.score)+'점':'제외';
    $('arrival'+i).textContent=mw(result.delivered[i]);
    $('event'+i).disabled=!$('useObserved').checked;
    $('event'+i).max=opts.days;
  });
  const observed=priority[0]?.observed;
  $('priority-note').textContent=(observed?'입력한 발생일 / 해당 연도 일수':'시험계통 기준 이용률 80% 이상 선로 비율')+
    '을 혼잡 지표로 사용합니다. '+($('useObserved').checked&&!observed?'모든 대상 권역의 발생일과 출처를 입력해야 발생일을 사용합니다. ':'')+
    '수요 지표는 판매량과 연간 순수입 대용값의 정규화 평균입니다. '+
    '점수 = 수요 비중 × 수요 지표 + 혼잡 비중 × 혼잡 지표. '+
    '수요 비중 '+fmt(opts.weight*100,0)+'%. 가중치를 켜면 점수가 배분에 반영됩니다.';
}
function applyCaps(){
  const auto=$('capMode').value==='data', share=read('capShare');
  $('v-capShare').textContent=fmt(share,0)+'%';
  $('capShare').disabled=!auto;
  REGIONS.forEach((r,i)=>{
    $('d'+i).disabled=auto;
    if(auto)$('d'+i).value=model?.regionalDownward?.[r]?
      Math.floor(model.regionalDownward[r].capMW*share/100*10+1e-8)/10:0;
  });
}
function renderMethod(){
  if(!model||!result)return;
  $('method-model').textContent='현재 계통 · '+fmt(model.buses.length,0)+' 모선 · '+
    fmt(model.edges.filter(e=>e[2]===0).length,0)+' AC 선로 · '+fmt(model.sourceHeadroom,2)+
    ' MW 호남 태양광·풍력 정격 여유 · '+fmt(model.frequency,0)+' Hz';
  $('method-caps').innerHTML=REGIONS.map((r,i)=>{
    const c=model.regionalDownward[r];
    return '<tr><td>'+esc(r)+'</td><td>'+fmt(c.matched,0)+' / '+fmt(c.eligible,0)+
      '</td><td>'+fmt(c.loadMW,3)+'</td><td>'+fmt(c.downMW,3)+'</td><td>'+fmt(c.capMW,3)+
      '</td><td>'+fmt(read('d'+i),3)+'</td></tr>';
  }).join('');
  const s=scenario(), pairs=[
    ['잉여전력',mw(s.surplus)],['여유용량 제한',fmt(s.congestion)+'%'],
    ['한도 방식',$('capMode').value==='data'?'자료 기반 · '+fmt(read('capShare'),0)+'%':'직접 입력'],
    ['배분 방식',s.priorityValue>0?'전체 권역 가중 목적값 최대화':'전체 권역 순편익 최대화'],
    ['우선점수 환산값',fmt(s.priorityValue,2)+' 원/kWh'],['지도 표시 대상',REGIONS[focusIndex]],
    ...REGIONS.map((r,i)=>[r+' 도달량',mw(result.delivered[i])]),
    ['지속 시간',fmt(s.hours)+' h'],['공급 가치',fmt(s.price,2)+' 원/kWh'],
    ['수도권 추가 가치',s.peak?fmt(s.premium,2)+' 원/kWh':'미적용'],
    ['연료비 + 변동 운영비',fmt(read('cost'),2)+' + '+fmt(read('variableOM'),2)+' 원/kWh'],
    ['망 요금',s.tariffOn?[s.tarGen,s.tarCap,s.tarOther].map(v=>fmt(v,2)).join(' / ')+' 원/kWh':'미적용'],
    ['추가 거리비',fmt(s.fee,3)+' 원/kWh·100km'],['고정비',money(s.fixed)],
    ['총 도달량',mw(result.totalDelivered)],['선로 / 변압기 손실 변화',mw(result.lineLoss)+' / '+mw(result.trafoLoss)],
    ['미활용량',mw(result.waste)],['추정 순편익',money(result.net)]
  ];
  $('method-current').innerHTML='<h3>현재 입력과 계산 결과</h3>'+pairs.map(([k,v])=>row(k,v)).join('');
}
function fillPresets(id,items,initial){
  $(id).innerHTML=items.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.label)+'</option>').join('');
  $(id).value=initial;
}
function valueNote(){
  const p=VALUE_PRESETS.find(p=>p.id===$('valuePreset').value);
  $('value-note').textContent=p?.note??'';
}
fillPresets('valuePreset',VALUE_PRESETS,'peak16');
fillPresets('fuelPreset',FUEL_PRESETS,'renewable');
valueNote();
$('valuePreset').onchange=()=>{
  const p=VALUE_PRESETS.find(p=>p.id===$('valuePreset').value);
  if(p?.value!==null)$('price').value=p.value;
  valueNote();schedule();
};
$('fuelPreset').onchange=()=>{
  const p=FUEL_PRESETS.find(p=>p.id===$('fuelPreset').value);
  if(p?.value!==null)$('cost').value=p.value;
  schedule();
};
$('price').addEventListener('input',()=>{$('valuePreset').value='custom';valueNote();});
$('cost').addEventListener('input',()=>{$('fuelPreset').value='custom';});
function calculate(){
  $('comparison').textContent='';
  applyCaps();
  $('v-surplus').textContent=mw(read('surplus'));
  $('v-congestion').textContent=fmt(read('congestion'),0)+'%';
  $('tariff-fields').hidden=!$('tariffOn').checked;
  if(!model)return;
  try {
    const opts=priorityOptions();priority=rankRegions(REGIONS,model.regionalStress,opts);
    const s=scenario();
    const dispatch=dispatchPriority(model,s,overrides,priority,$('dispatchFocus').value,optimizeNetwork);
    result=dispatch.result;focusIndex=dispatch.focusIndex;
  } catch(e){$('status').textContent=e.message;return;}
  const s=scenario();
  $('m-surplus').textContent=mw(result.curtailed);
  $('m-delivered').textContent=mw(result.totalDelivered);
  $('m-loss').textContent=mw(result.lineLoss);
  $('m-waste').textContent=mw(result.waste);
  $('m-net').textContent=money(result.net);
  $('m-hours').textContent=fmt(s.hours)+'시간 기준';
  $('dest-results').innerHTML='<h3>수요지 전달량</h3>'+REGIONS.map((r,i)=>
    row(r,mw(result.delivered[i]))+'<div class="bar"><i style="width:'+Math.min(100,100*result.delivered[i]/Math.max(1,s.demands[i]))+'%"></i></div>').join('');
  $('cost-results').innerHTML='<h3>가치와 비용</h3>'+row('공급 가치',money(result.value))+
    row('추가 발전비',money(result.generation))+row('선로 이용비',money(result.transit))+
    row('별도 이용요금',money(result.tariff))+row('고정비',money(result.fixed))+row('추정 순편익',money(result.net),true)+
    row('우선점수 환산액 · 가정',money(result.priorityBonus))+row('가중 목적값 · 환산',money(result.objective),true);
  $('balance').textContent='전력 수지 · 투입 '+mw(result.source)+' = 도달 '+mw(result.totalDelivered)+
    ' + 추가 선로 손실 '+mw(result.lineLoss)+' + 추가 변압기 손실 '+mw(result.trafoLoss)+
    '. 손실은 기준 대비 증감이며 음수는 기존 손실 감소를 뜻합니다. 잉여전력 중 투입하지 않은 양은 최종 미활용량입니다.';
  $('map-surplus').textContent=mw(result.curtailed);
  $('map-source').textContent='투입 '+mw(result.source)+' · 미활용 '+mw(result.waste);
  $('v-demandWeight').textContent=fmt(read('demandWeight'),0)+'%';
  $('map-dest-label').textContent=REGIONS[focusIndex]+' 구제 도달';
  $('map-metro').textContent=mw(result.delivered[focusIndex]);
  $('map-metro-share').textContent='전체 도달 중 '+fmt(100*result.delivered[focusIndex]/Math.max(1e-9,result.totalDelivered))+'%';
  renderPriority();
  refreshFlow();
  drawBase();updateDetailValues();renderTable();renderMethod();
}
function setModel(m){
  validateModel(m);
  if(m.allocationBasis!=='thermal-down-v2'||!REGIONS.every(r=>m.regionalDownward?.[r]&&m.regionalStress?.[r]))
    throw Error('새 산정 방식으로 계통 JSON을 다시 생성하세요.');
  model=m;result=null;overrides={};selected=-1;page=0;visuals=[];particles=[];
  $('surplus').max=Math.max(6000,Math.ceil(model.sourceHeadroom/50)*50);
  $('status').textContent=fmt(model.buses.length,0)+' 모선 · '+fmt(model.edges.filter(e=>e[2]===0).length,0)+' AC 선로';
  $('empty').hidden=true;resetView();filterLines();showDetail();calculate();
}
function point(b){
  return [view.cx+(b[4]-view.lon)*view.scale+panX,view.cy-(b[3]-view.lat)*view.scale*1.2+panY];
}
function refreshFlow(){
  visuals=[];particles=[];
  const mode=$('flowMode').value,threshold=Math.max(0,Math.min(10000,read('flowThreshold')));
  const legend=$('flow-legend');
  const item=(color,label)=>'<span><i class="flow-swatch" style="background:'+color+'"></i>'+label+'</span>';
  legend.innerHTML=(mode==='total'?item(flowColors.total,'기준 포함 총조류'):'')+
    item(flowColors.metro,REGIONS[focusIndex]+' 거래 기여')+
    (mode==='incremental'?item(flowColors.other,'나머지 권역 거래 기여'):'')+
    item('#829194','미사용·표시 기준 미만')+'<span><i class="dash"></i>직류 연결</span>';
  $('flow-note').textContent=mode==='total'?
    '청색은 기준과 추가 조류를 합한 값입니다. 빨간색은 선택 권역 거래의 추가 기여입니다.':
    mode==='focus'?'선택 권역 거래에 따른 선로별 추가 조류만 표시합니다.':
    '빨간색과 청록색은 권역별 추가 조류 기여입니다. 반대 방향 기여는 상쇄될 수 있습니다.';
  $('flow-note').textContent+=' 점은 방향을 표시합니다. '+fmt(threshold,0)+' MW 미만은 회색으로 표시합니다.';
  if(result&&result.delivered[focusIndex]<1e-6&&mode!=='total')
    $('flow-note').textContent+=' 선택 권역 도달량이 0이어서 빨간 선이 없습니다.';
  if(!model||!result)return;
  for(let i=0;i<model.edges.length;i++){
    const e=model.edges[i];if(e[2]!==0)continue;
    const parts=flowParts(e,result.delta[i],result.delivered,mode,threshold,focusIndex);
    parts.forEach((p,j)=>visuals.push({...p,i,offset:parts.length>1?(j===0?-1.8:1.8):0}));
  }
  visuals.sort((a,b)=>Math.abs(a.value)-Math.abs(b.value));
  for(const type of ['metro','other','total'])
    particles.push(...visuals.filter(p=>p.type===type).slice(-160));
}
function segment(i,offset=0){
  const e=model.edges[i],a=point(model.buses[e[0]]),b=point(model.buses[e[1]]);
  const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)||1;
  const ox=-dy/len*offset,oy=dx/len*offset;
  return [[a[0]+ox,a[1]+oy],[b[0]+ox,b[1]+oy]];
}
function resetView(){zoom=1;panX=0;panY=0;drawBase();}
function drawBase(){
  const rect=canvas.getBoundingClientRect(),w=rect.width,h=rect.height,dpr=Math.min(2,devicePixelRatio||1);
  if(!w||!h)return;
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  baseCanvas.width=canvas.width;baseCanvas.height=canvas.height;
  const c=baseCanvas.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);
  c.fillStyle='#c9e0e2';c.fillRect(0,0,w,h);
  if(!model){c.fillStyle='#46625b';c.font='14px system-ui';c.fillText('계통 파일을 열면 지도에 선로가 표시됩니다.',20,35);return;}
  const lats=model.buses.map(b=>b[3]),lons=model.buses.map(b=>b[4]);
  const minLat=Math.min(...lats),maxLat=Math.max(...lats),minLon=Math.min(...lons),maxLon=Math.max(...lons);
  const scale=Math.min((w-65)/Math.max(.01,maxLon-minLon),(h-65)/(1.2*Math.max(.01,maxLat-minLat)))*zoom;
  view={cx:w/2,cy:h/2,lon:(minLon+maxLon)/2,lat:(minLat+maxLat)/2,scale};
  c.fillStyle='#e9eee1';c.strokeStyle='#9db8a9';c.lineWidth=1;
  for(const ring of LAND){
    c.beginPath();
    ring.forEach(([lon,lat],i)=>{const p=point([0,0,0,lat,lon]);if(i)c.lineTo(...p);else c.moveTo(...p);});
    c.closePath();c.fill();c.stroke();
  }
  c.strokeStyle='#bcd1cb';c.lineWidth=.7;c.font='10px system-ui';c.fillStyle='#607d73';
  for(let lon=Math.floor(minLon)-2;lon<=Math.ceil(maxLon)+2;lon+=.5){
    const x=point([0,0,0,view.lat,lon])[0];c.beginPath();c.moveTo(x,0);c.lineTo(x,h);c.stroke();
    if(x>5&&x<w-35)c.fillText(lon+'°',x+3,13);
  }
  for(let lat=Math.floor(minLat)-2;lat<=Math.ceil(maxLat)+2;lat+=.5){
    const y=point([0,0,0,lat,view.lon])[1];c.beginPath();c.moveTo(0,y);c.lineTo(w,y);c.stroke();
    if(y>20&&y<h-15)c.fillText(lat+'°',4,y-3);
  }
  c.strokeStyle='#829194';c.globalAlpha=.52;
  for(let i=0;i<model.edges.length;i++){
    const e=model.edges[i];if(e[2]!==0)continue;
    const a=point(model.buses[e[0]]),b=point(model.buses[e[1]]);
    c.lineWidth=Math.max(.7,Math.min(1.8,zoom*.8));c.beginPath();c.moveTo(...a);c.lineTo(...b);c.stroke();
  }
  c.globalAlpha=1;
  for(const p of visuals){
    const [a,b]=segment(p.i,p.offset);
    c.strokeStyle=flowColors[p.type];c.globalAlpha=.92;
    c.lineWidth=Math.min(4.5,1.4+Math.log10(1+Math.abs(p.value)/5)*.85);
    c.beginPath();c.moveTo(...a);c.lineTo(...b);c.stroke();
  }
  c.globalAlpha=1;
  c.setLineDash([5,4]);c.strokeStyle='#586d80';c.lineWidth=2;
  for(const e of model.dcLines||[]){const a=point(model.buses[e[0]]),b=point(model.buses[e[1]]);c.beginPath();c.moveTo(...a);c.lineTo(...b);c.stroke();}
  c.setLineDash([]);
  c.fillStyle='#56706b';
  for(const b of model.buses){const [x,y]=point(b);c.beginPath();c.arc(x,y,Math.min(2,1.05*zoom),0,Math.PI*2);c.fill();}
  if(selected>=0&&model.edges[selected]?.[2]===0){
    const e=model.edges[selected],a=point(model.buses[e[0]]),b=point(model.buses[e[1]]);
    c.strokeStyle='#172c43';c.lineWidth=2;c.setLineDash([3,3]);c.beginPath();c.moveTo(...a);c.lineTo(...b);c.stroke();c.setLineDash([]);
  }
  c.font='bold 12px system-ui';c.fillStyle='#204c43';c.strokeStyle='#dcebe7';c.lineWidth=3;
  for(const region of ['호남','수도권','충청','영남','강원','제주']){
    if(result&&(region==='호남'||region===REGIONS[focusIndex]))continue;
    const bs=model.buses.filter(b=>b[1]===region);if(!bs.length)continue;
    const pos=point([0,0,0,bs.reduce((a,b)=>a+b[3],0)/bs.length,bs.reduce((a,b)=>a+b[4],0)/bs.length]);
    c.strokeText(region,...pos);c.fillText(region,...pos);
  }
  if(result){
    for(const [region,label,color,side] of [
      ['호남','호남권 잉여 '+mw(result.curtailed),'#236f73',-1],
      [REGIONS[focusIndex],REGIONS[focusIndex]+' 구제 '+mw(result.delivered[focusIndex]),flowColors.metro,1]
    ]){
      const bs=model.buses.filter(b=>b[1]===region);if(!bs.length)continue;
      const [x,y]=point([0,0,0,bs.reduce((a,b)=>a+b[3],0)/bs.length,bs.reduce((a,b)=>a+b[4],0)/bs.length]);
      if(x<0||x>w||y<0||y>h)continue;
      c.font='bold 12px system-ui';
      const width=Math.min(w-16,c.measureText(label).width+20),height=27;
      const lx=Math.max(8,Math.min(w-width-8,side<0?x-width-18:x+18));
      const ly=Math.max(82,Math.min(h-height-14,y-32));
      c.strokeStyle=color;c.lineWidth=1.5;c.beginPath();c.moveTo(x,y);c.lineTo(side<0?lx+width:lx,ly+height/2);c.stroke();
      c.fillStyle=color;c.beginPath();c.arc(x,y,3.5,0,Math.PI*2);c.fill();
      c.beginPath();c.roundRect(lx,ly,width,height,7);c.fill();
      c.fillStyle='#fff';c.textBaseline='middle';c.fillText(label,lx+10,ly+height/2);c.textBaseline='alphabetic';
    }
  }
}
function animate(time){
  if(time-frame>32||!frame){
    frame=time;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(w&&h&&baseCanvas.width){
      ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
      ctx.clearRect(0,0,w,h);ctx.drawImage(baseCanvas,0,0,w,h);
      if(enabled&&model&&result&&view){
        for(const p of particles){
          const [a,b]=segment(p.i,p.offset);
          const speed=Math.min(1.6,.55+Math.log10(1+Math.abs(p.value)/5)*.4);
          const t=(time/2100*speed+(p.i%19)/19)%1, u=p.value>=0?t:1-t;
          ctx.fillStyle=flowColors[p.type];ctx.strokeStyle='#fff';ctx.lineWidth=.8;
          ctx.beginPath();ctx.arc(a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,2.5,0,Math.PI*2);ctx.fill();ctx.stroke();
        }
      }
    }
  }
  requestAnimationFrame(animate);
}
function distance(x,y,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);
}
function pick(x,y){
  if(!model||!view)return;
  let best=9,index=-1;
  model.edges.forEach((e,i)=>{if(e[2]!==0)return;const d=distance(x,y,point(model.buses[e[0]]),point(model.buses[e[1]]));if(d<best){best=d;index=i;}});
  if(index>=0)select(index);
}
canvas.addEventListener('pointerdown',e=>{drag={x:e.offsetX,y:e.offsetY,px:panX,py:panY,moved:false};canvas.setPointerCapture(e.pointerId);});
canvas.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.offsetX-drag.x,dy=e.offsetY-drag.y;
  if(Math.hypot(dx,dy)>4)drag.moved=true;
  if(drag.moved){panX=drag.px+dx;panY=drag.py+dy;drawBase();}});
canvas.addEventListener('pointerup',e=>{if(drag&&!drag.moved)pick(e.offsetX,e.offsetY);drag=null;});
canvas.addEventListener('pointercancel',()=>drag=null);
canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=Math.max(.7,Math.min(12,zoom*(e.deltaY<0?1.2:1/1.2)));drawBase();},{passive:false});
$('reset-map').onclick=resetView;
$('animate').onclick=()=>{enabled=!enabled;$('animate').textContent=enabled?'흐름 정지':'흐름 재생';$('animate').setAttribute('aria-pressed',String(enabled));};
function select(i){selected=i;showDetail();drawBase();renderTable();}
function showDetail(){
  if(!model||selected<0){$('detail').textContent='지도 또는 표에서 선로를 선택하면 기준·추가·수도권 기여 조류를 확인할 수 있습니다.';return;}
  const e=model.edges[selected],a=model.buses[e[0]],b=model.buses[e[1]];
  const kind=['송전선','2권선 변압기','3권선 변압기 등가'][e[2]];
  $('detail').innerHTML='<b>'+esc(e[3])+'</b> · '+esc(kind)+'<br>'+esc(a[0])+' → '+esc(b?.[0]??'가상 중성점')+
    ' · '+fmt(e[4],0)+' kV · '+fmt(e[8])+' km<br>R '+fmt(e[5],7)+' pu · X '+fmt(e[6],7)+
    ' pu · 정격 '+fmt(e[7])+' MVA<br><span id="detail-flow"></span>'+
    '<label>이 선로 여유용량 제한 <output id="line-limit-value"></output><input id="line-limit" type="range" min="0" max="100" step="1" value="'+
    (overrides[selected]??read('congestion'))+'"></label><button id="clear-line">전체 설정 따르기</button>';
  $('line-limit').oninput=e=>{overrides[selected]=Number(e.target.value);$('line-limit-value').textContent=e.target.value+'%';schedule();};
  $('clear-line').onclick=()=>{delete overrides[selected];showDetail();schedule();};
  updateDetailValues();
}
function updateDetailValues(){
  if(selected<0||!result||!$('detail-flow'))return;
  $('detail-flow').textContent='기준 '+mw(model.edges[selected][9])+' · 변경 '+mw(result.flows[selected])+
    ' · 추가 '+mw(result.delta[selected])+' · '+REGIONS[focusIndex]+' 기여 '+mw(model.edges[selected][10+focusIndex]*result.delivered[focusIndex])+
    ' · 정격 이용률 '+fmt(100*result.loading[selected])+'%';
  if($('line-limit-value'))$('line-limit-value').textContent=(overrides[selected]??read('congestion'))+'%';
  if($('line-limit'))$('line-limit').value=overrides[selected]??read('congestion');
}
function filterLines(){
  if(!model){filtered=[];return;}
  const q=$('search').value.trim().toLowerCase();
  filtered=model.edges.map((e,i)=>i).filter(i=>{
    const e=model.edges[i];return e[2]===0&&(!q||[e[3],model.buses[e[0]][0],model.buses[e[1]][0]].join(' ').toLowerCase().includes(q));
  });
  page=0;renderTable();
}
function renderTable(){
  if(!model||!result)return;
  const size=40,pages=Math.max(1,Math.ceil(filtered.length/size));page=Math.min(page,pages-1);
  $('line-rows').innerHTML=filtered.slice(page*size,(page+1)*size).map(i=>{
    const e=model.edges[i];return '<tr data-i="'+i+'" class="'+(i===selected?'selected':'')+'"><td>'+esc(e[3])+
      '</td><td>'+fmt(e[4],0)+'</td><td>'+fmt(e[8])+'</td><td>'+fmt(e[5],7)+'</td><td>'+fmt(e[6],7)+
      '</td><td>'+fmt(e[7])+'</td><td>'+fmt(e[9])+'</td><td>'+fmt(result.delta[i])+'</td><td>'+fmt(result.loading[i]*100)+'%</td></tr>';
  }).join('');
  $('page').textContent=(page+1)+' / '+pages+' · '+fmt(filtered.length,0)+'개';
  $('prev').disabled=page===0;$('next').disabled=page>=pages-1;
}
$('line-rows').onclick=e=>{const tr=e.target.closest('tr[data-i]');if(tr)select(Number(tr.dataset.i));};
$('search').oninput=filterLines;
$('prev').onclick=()=>{page--;renderTable();};$('next').onclick=()=>{page++;renderTable();};
for(const id of [...Object.keys(defaults),'peak','tariffOn','capMode','dispatchFocus','priorityOn','priorityValue','useObserved','eventYear','eventSource',...REGIONS.map((_,i)=>'event'+i)])$(id).addEventListener('input',schedule);
$('flowMode').addEventListener('input',()=>{refreshFlow();drawBase();});
$('flowThreshold').addEventListener('input',()=>{refreshFlow();drawBase();});
$('reset-settings').onclick=()=>{
  for(const [id,v] of Object.entries(defaults))$(id).value=v;
  $('peak').checked=false;$('tariffOn').checked=true;
  $('capMode').value='data';$('dispatchFocus').value='0';
  $('priorityOn').checked=true;$('priorityValue').value=30;$('useObserved').checked=false;$('eventYear').value=2025;$('eventSource').value='';
  REGIONS.forEach((_,i)=>$('event'+i).value='');
  $('flowMode').value='incremental';$('flowThreshold').value=5;refreshFlow();drawBase();
  $('valuePreset').value='peak16';$('fuelPreset').value='renewable';valueNote();
  overrides={};showDetail();schedule();
};
$('compare').onclick=()=>{
  if(!model){$('comparison').textContent='계통 파일을 먼저 여세요.';return;}
  const s=scenario();
  const rows=VALUE_PRESETS.filter(p=>p.value!==null).map(p=>{
    const r=dispatchPriority(model,{...s,price:p.value},overrides,priority,$('dispatchFocus').value,optimizeNetwork).result;
    return row(p.label+'원/kWh',mw(r.totalDelivered)+' · '+money(r.net));
  });
  $('comparison').innerHTML='<p>현재 발전비와 망 요금을 유지한 비교입니다. 회피 연료비와 SMP는 대안 가치 기준입니다.</p>'+rows.join('');
};
$('file').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{setModel(JSON.parse(await f.text()));}catch(err){$('status').textContent='파일 오류 · '+err.message;}
  e.target.value='';
};
new ResizeObserver(()=>drawBase()).observe(canvas);
if(globalThis.GRID_MODEL){try{setModel(globalThis.GRID_MODEL);}catch(e){$('status').textContent=e.message;}}
else{calculate();refreshFlow();drawBase();}
function changeView(){
  const method=location.hash==='#methodology';
  $('simulator').hidden=method;$('methodology').hidden=!method;
  $('method-link').href=method?'#simulator':'#methodology';
  $('method-link').textContent=method?'시뮬레이터':'설명·근거';
  window.scrollTo(0,0);
  if(!method)drawBase();
}
window.addEventListener('hashchange',changeView);
changeView();
requestAnimationFrame(animate);
