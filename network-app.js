import { REGIONS, validateModel, optimizeNetwork } from './network-engine.js';
import { LAND } from './land.js';
import { VALUE_PRESETS, FUEL_PRESETS } from './network-economics.js';
import { flowParts } from './network-flow-view.js';
import { CONSTRAINT_TARGETS, CONSTRAINT_GROUPS, makeConstraintScreen, screenScenario } from './network-congestion.js';
import { storageEnvelope, batteryThroughputCostPerKWh, computeWorkloadShift } from './network-flex.js';

const $=id=>document.getElementById(id);
const fmt=(n,d=1)=>Number.isFinite(n)?n.toLocaleString('ko-KR',{maximumFractionDigits:d}):'—';
const mw=n=>fmt(n)+' MW';
const money=n=>Math.abs(n)>=1e8?fmt(n/1e8,2)+' 억 원':fmt(n,0)+' 원';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const defaults={surplus:2500,congestion:20,hours:4,overloadTolerance:0,price:123.65,premium:0,cost:0,variableOM:0,fee:0,fixed:0,tarGen:1.92,tarCap:2.44,tarOther:1.42};
const flexDefaults={essCapacity:100,essPower:25,essRte:85,flexPeakHours:4,flexPeakValue:123.65,flexPeakCongestion:20,essCapex:325000,essLife:15,essCycles:365,
  computeIT:100,computeShare:35,pueMetro:1.56,pueHonam:1.56,computeCost:0,surplusCost:0};
let model=null,screen=null,screens=[],result=null,overrides={},selected=-1,enabled=true,page=0,filtered=[],frame=0,scheduled=0;
let focusIndex=0,sourceComparisons=[],flexSummary=null,mixHasRun=false;
let zoom=1,panX=0,panY=0,drag=null,view=null,baseCanvas=document.createElement('canvas'),particles=[],visuals=[];
const flowColors={metro:'#e22d42',other:'#008c9a',total:'#28799a'};
const canvas=$('map'),ctx=canvas.getContext('2d');
const read=id=>{const v=Number($(id).value);return Number.isFinite(v)?Math.max(0,v):0;};
function scenario(){return {surplus:read('surplus'),congestion:read('congestion'),
  ...screenScenario(screen,CONSTRAINT_TARGETS.map((_,i)=>({active:$('bind'+i).checked,mw:read('need'+i)})),
    CONSTRAINT_GROUPS.map((_,i)=>read('room'+i))),
  hours:read('hours'),price:read('price'),overloadTolerance:read('overloadTolerance'),
  premium:read('premium'),cost:read('cost')+read('variableOM'),fee:read('fee'),fixed:read('fixed'),
  peak:$('peak').checked,tariffOn:$('tariffOn').checked,tarGen:read('tarGen'),
  tarCap:read('tarCap'),tarOther:read('tarOther')};}
function optimizeScenarios(s){
  if(!screens.length)return {screen,result:optimizeNetwork(model,s,overrides),alternatives:[]};
  const requested=CONSTRAINT_TARGETS.map((_,i)=>({active:$('bind'+i).checked,mw:read('need'+i)}));
  const room=CONSTRAINT_GROUPS.map((_,i)=>read('room'+i));
  let best=null;const alternatives=[];
  for(const candidate of screens){
    const r=optimizeNetwork(candidate.model,{...s,...screenScenario(candidate,requested,room)},overrides);
    alternatives.push({label:candidate.sourceLabel,headroom:candidate.model.sourceHeadroom,
      delivered:r.totalDelivered,net:r.net});
    if(!best||r.net>best.result.net+1e-5)best={screen:candidate,result:r};
  }
  return {...best,alternatives};
}
function row(label,value,total=false){return '<div class="result-row'+(total?' total':'')+'"><span>'+esc(label)+'</span><b>'+esc(value)+'</b></div>';}
const mwh=n=>fmt(n,2)+' MWh';
function storageForBudget(s,budgetMWh,unitCost){
  const peakHours=read('flexPeakHours'), sourceCost=read('surplusCost');
  const sourceMW=s.hours>0?Math.min(s.surplus,Math.max(0,budgetMWh)/s.hours):0;
  const envelope=storageEnvelope({surplusMW:sourceMW,sourceLimitMW:model.sourceHeadroom,surplusHours:s.hours,
    capacityMWh:read('essCapacity'),powerMW:read('essPower'),roundTripEfficiency:read('essRte'),peakHours});
  if(unitCost===null)return {envelope,ess:null};
  let flow=null;
  if(envelope.maximumDischargeMW>1e-9&&envelope.efficiency>0){
    const peakScreen=screenScenario(screen,CONSTRAINT_TARGETS.map((_,i)=>({active:$('bind'+i).checked,mw:read('need'+i)})),
      CONSTRAINT_GROUPS.map((_,i)=>read('peakRoom'+i)));
    const essScenario={...s,...peakScreen,congestion:read('flexPeakCongestion'),price:read('flexPeakValue'),
      surplus:envelope.maximumDischargeMW,hours:peakHours,cost:unitCost+sourceCost/envelope.efficiency,fixed:0};
    // The storage inverter uses the selected Honam injection pattern.
    flow=optimizeNetwork({...model,sourceHeadroom:envelope.maximumDischargeMW},essScenario,overrides);
  }
  const injection=(flow?.source??0)*peakHours, delivered=(flow?.totalDelivered??0)*peakHours;
  const charge=envelope.efficiency>0?injection/envelope.efficiency:0;
  return {envelope,ess:{charge,injection,delivered,batteryLoss:Math.max(0,charge-injection),
    networkLoss:injection-delivered,unused:Math.max(0,envelope.availableMWh-charge),
    net:flow?.net??0,batteryCost:injection*1000*unitCost,sourceCost:charge*1000*sourceCost}};
}
function computeForBudget(s,budgetMWh){
  const sourceMW=s.hours>0?Math.min(s.surplus,Math.max(0,budgetMWh)/s.hours):0;
  return computeWorkloadShift({surplusMW:sourceMW,sourceLimitMW:model.sourceHeadroom,surplusHours:s.hours,
    peakHours:read('flexPeakHours'),itMW:read('computeIT'),flexibleShare:read('computeShare'),
    metroPUE:read('pueMetro'),honamPUE:read('pueHonam'),
    peakValuePerKWh:read('flexPeakValue')+(s.peak?s.premium:0),surplusOpportunityCost:read('surplusCost'),
    shiftCostPerITkWh:read('computeCost')});
}
function renderFlex(s){
  if(mixHasRun){
    $('flex-mix-results').textContent='설정이 변경됐습니다. 통합 배분을 다시 계산하세요.';
    mixHasRun=false;
  }
  const sourceCost=read('surplusCost'), totalMWh=s.surplus*s.hours;
  const unitCost=batteryThroughputCostPerKWh({capexPerKWh:read('essCapex'),lifetimeYears:read('essLife'),
    cyclesPerYear:read('essCycles')});
  const {envelope,ess}=storageForBudget(s,totalMWh,unitCost);
  if(unitCost!==null){
    $('ess-results').innerHTML=row('충전 가능 상한',mwh(envelope.chargeMWh))+
      row('계통 주입 상한',mw(envelope.maximumDischargeMW))+row('실제 충전',mwh(ess.charge))+
      row('배터리 변환 손실',mwh(ess.batteryLoss))+row('선로·변압기 손실 변화',mwh(ess.networkLoss))+
      row('수요지 도달',mwh(ess.delivered))+row('배터리 비용 단가',fmt(unitCost,2)+' 원/kWh')+
      row('배터리 비용 / 충전 비용',money(ess.batteryCost)+' / '+money(ess.sourceCost))+
      row('추정 순편익',money(ess.net),true);
  } else {
    $('ess-results').innerHTML='<p class="notice">사업 수명과 연간 충방전 횟수는 0보다 커야 합니다.</p>';
  }
  const computePotential=computeForBudget(s,totalMWh);
  const compute=computePotential.netBenefit>0?computePotential:{...computePotential,itMWh:0,honamFacilityMWh:0,
    metroAvoidedMWh:0,netEnergyChangeMWh:0,unusedSurplusMWh:computePotential.availableMWh,
    grossValue:0,surplusCost:0,shiftingCost:0,netBenefit:0};
  $('compute-results').innerHTML=row('이동한 IT 에너지',mwh(compute.itMWh))+
    row('호남 시설 소비',mwh(compute.honamFacilityMWh))+row('수도권 피크 부하 절감',mwh(compute.metroAvoidedMWh))+
    row('전체 전력수요 순감소',mwh(compute.netEnergyChangeMWh))+
    row('이전 비용 / 잉여 비용',money(compute.shiftingCost)+' / '+money(compute.surplusCost))+
    row('가능량 전부 이동 시 순편익',money(computePotential.netBenefit))+
    row('추정 순편익',money(compute.netBenefit),true);
  const directFlow=sourceCost===s.cost?result:optimizeNetwork(model,{...s,cost:sourceCost},overrides);
  const direct={used:directFlow.source*s.hours,relief:directFlow.totalDelivered*s.hours,
    loss:(directFlow.lineLoss+directFlow.trafoLoss)*s.hours,unused:directFlow.waste*s.hours,net:directFlow.net};
  const rows=[['직접 송전',direct]];
  if(ess)rows.push(['ESS 후 송전',{used:ess.charge,relief:ess.delivered,loss:ess.batteryLoss+ess.networkLoss,unused:ess.unused,net:ess.net}]);
  rows.push(['연산 이동',{used:compute.honamFacilityMWh,relief:compute.metroAvoidedMWh,loss:null,
    unused:compute.unusedSurplusMWh,net:compute.netBenefit}]);
  $('flex-compare').innerHTML=rows.map(([label,r])=>'<tr><td>'+esc(label)+'</td><td>'+fmt(r.used,2)+
    '</td><td>'+fmt(r.relief,2)+'</td><td>'+(r.loss===null?'해당 없음':fmt(r.loss,2))+
    '</td><td>'+fmt(r.unused,2)+'</td><td>'+money(r.net)+'</td></tr>').join('');
  const best=rows.reduce((a,b)=>b[1].net>a[1].net?b:a,['미적용',{net:0}]);
  $('flex-winner').textContent=best[1].net>1e-6?'현재 가정에서 순편익이 가장 큰 대안: '+best[0]+' · '+money(best[1].net):
    '현재 가정에서 양의 순편익이 확인된 대안이 없습니다.';
  flexSummary={ess,compute,unitCost,best:best[0]};
}
function optimizeFlexMix(s){
  const unitCost=batteryThroughputCostPerKWh({capexPerKWh:read('essCapex'),lifetimeYears:read('essLife'),
    cyclesPerYear:read('essCycles')});
  if(unitCost===null)throw Error('ESS 사업 수명과 연간 충방전 횟수를 확인하세요.');
  const raw=s.surplus*s.hours, total=Math.min(s.surplus,model.sourceHeadroom)*s.hours;
  const empty={used:0,relief:0,loss:0,net:0};
  if(total<=0||s.hours<=0)return {direct:empty,ess:empty,compute:empty,unused:raw,net:0};
  const essCap=Math.min(total,read('essCapacity'),read('essPower')*s.hours);
  const computeCap=computeForBudget(s,total).honamFacilityMWh;
  const points=values=>[...new Set(values.map(v=>Math.round(Math.max(0,Math.min(total,v))*1e6)/1e6))].sort((a,b)=>a-b);
  const directBudgets=points([...Array.from({length:11},(_,i)=>total*i/10),
    total-essCap,total-computeCap,total-essCap-computeCap]);
  const essBudgets=points(Array.from({length:6},(_,i)=>essCap*i/5));
  const directOptions=directBudgets.map(b=>{
    if(b<=0)return empty;
    const f=optimizeNetwork(model,{...s,surplus:b/s.hours,cost:read('surplusCost')},overrides);
    return {used:f.source*s.hours,relief:f.totalDelivered*s.hours,loss:(f.lineLoss+f.trafoLoss)*s.hours,net:f.net};
  });
  const essOptions=essBudgets.map(b=>{
    if(b<=0)return empty;
    const e=storageForBudget(s,b,unitCost).ess;
    return {used:e.charge,relief:e.delivered,loss:e.batteryLoss+e.networkLoss,net:e.net};
  });
  let best={direct:empty,ess:empty,compute:empty,unused:raw,net:0};
  for(const direct of directOptions)for(const ess of essOptions){
    const remaining=total-direct.used-ess.used;
    if(remaining < -1e-6)continue;
    const c=computeForBudget(s,Math.max(0,remaining));
    const compute=c.netBenefit>0?{used:c.honamFacilityMWh,relief:c.metroAvoidedMWh,loss:null,net:c.netBenefit}:empty;
    const net=direct.net+ess.net+compute.net;
    if(net>best.net+1e-5)best={direct,ess,compute,net,unused:Math.max(0,raw-direct.used-ess.used-compute.used)};
  }
  return best;
}
function schedule(){if(!scheduled)scheduled=requestAnimationFrame(()=>{scheduled=0;calculate();});}
$('constraint-inputs').innerHTML=CONSTRAINT_TARGETS.map((t,i)=>
  '<div class="constraint-row"><label class="check"><input id="bind'+i+'" type="checkbox" '+
  (i===0?'checked ':'')+(t.group<0?'disabled ':'')+'> '+esc(t.label)+' · '+esc(t.evidence)+'</label>'+
  (t.group>=0?'<label>대체 대상 상한 가정 (MW)<input id="need'+i+'" type="number" min="0" step="any" value="2500"></label>':
  '<input id="need'+i+'" type="hidden" value="0">')+'</div>').join('');
$('corridor-inputs').innerHTML=CONSTRAINT_GROUPS.map((g,i)=>
  '<label>'+esc(g.label)+' · 추가 유입·유출 허용 (MW)<input id="room'+i+'" type="number" min="0" step="any" value="1000"></label>').join('');
$('peak-corridor-inputs').innerHTML=CONSTRAINT_GROUPS.map((g,i)=>
  '<label>'+esc(g.label)+' · 피크 추가 허용 (MW)<input id="peakRoom'+i+'" type="number" min="0" step="any" value="1000"></label>').join('');
function renderConstraints(){
  $('constraint-results').innerHTML=CONSTRAINT_TARGETS.map((t,i)=>
    '<tr><td>'+esc(t.label)+'</td><td>'+esc(t.evidence)+'</td><td>'+
    (!screen?'자료 재생성 필요':fmt(screen.loadMW[i],1)+' / '+fmt(screen.downMW[i],1))+
    '</td><td>'+($('bind'+i).checked&&t.group>=0?
      (screen?.downMW[i]===0?'감발 여지 없음':'시나리오 활성'):'배분 제외')+
    '</td><td>'+mw(result.delivered[i])+'</td></tr>').join('');
  $('corridor-results').innerHTML=CONSTRAINT_GROUPS.map((g,i)=>{
    const c=screen?.groups[i],change=c?c.coefficients.reduce((v,h,j)=>v+h*result.delivered[j],0):0;
    return '<tr><td>'+esc(g.label)+'</td><td>'+(c?fmt(c.lines,0):'—')+'</td><td>'+
      (c?fmt(c.baseline,1):'—')+'</td><td>'+fmt(change,2)+'</td><td>'+mw(read('room'+i))+'</td></tr>';
  }).join('');
  const blocked=model.edges.filter(e=>Math.abs(e[9])>e[7]+1e-6&&e[7]>0);
  $('limit-note').textContent='기준 조류가 정격을 넘는 모델 설비 '+fmt(blocked.length,0)+'개. '+
    (result.totalDelivered<1e-6?'현재 조건에서 경제성·선로·구간 제약을 만족하는 배분을 찾지 못했습니다. ':'')+
    (read('overloadTolerance')>0?'정격 초과 설비에 민감도 허용치를 적용 중입니다. 실제 운전 한도가 아닙니다.':
    '기준 초과 설비는 더 악화할 수 없습니다. 허용률을 바꾸면 가정에 따른 민감도를 비교할 수 있습니다.');
  const s=scenario(), blockers=[];
  s.demands.forEach((cap,j)=>{
    if(cap<=0)return;
    const i=model.edges.findIndex((e,k)=>Math.abs(e[9])>e[7]+1e-6&&
      (e[9]>=0?e[10+j]:-e[10+j])>1e-9&&result.limits[k]-Math.abs(e[9])<1e-8);
    if(i>=0)blockers.push(CONSTRAINT_TARGETS[j].label+' 단독 배분 시 '+model.edges[i][3]+'의 기준 초과를 악화시킵니다.');
  });
  $('limit-note').textContent+=' '+blockers.join(' ');
  $('source-comparisons').innerHTML=sourceComparisons.map(a=>
    '<tr><td>'+esc(a.label)+'</td><td>'+mw(a.headroom)+'</td><td>'+mw(a.delivered)+
    '</td><td>'+money(a.net)+'</td><td>'+(a.label===screen?.sourceLabel?'선택':'')+'</td></tr>').join('');
}
function renderMethod(){
  if(!model||!result)return;
  $('method-model').textContent='현재 계통 · '+fmt(model.buses.length,0)+' 모선 · '+
    fmt(model.edges.filter(e=>e[2]===0).length,0)+' AC 선로 · '+fmt(model.sourceHeadroom,2)+
    ' MW 호남 태양광·풍력 정격 여유 · '+fmt(model.frequency,0)+' Hz';
  const s=scenario(), pairs=[
    ['잉여전력',mw(s.surplus)],['여유용량 제한',fmt(s.congestion)+'%'],
    ['기준 초과 허용 민감도',fmt(s.overloadTolerance)+'%'],
    ['선택 투입 분포',screen?.sourceLabel??'자료 없음'],
    ['배분 방식','선택된 수요측 제약 후보의 순편익 최대화'],['지도 표시 대상',CONSTRAINT_TARGETS[focusIndex].label],
    ...CONSTRAINT_TARGETS.map((r,i)=>[r.label+' 도달량',mw(result.delivered[i])]),
    ['지속 시간',fmt(s.hours)+' h'],['공급 가치',fmt(s.price,2)+' 원/kWh'],
    ['수도권 추가 가치',s.peak?fmt(s.premium,2)+' 원/kWh':'미적용'],
    ['연료비 + 변동 운영비',fmt(read('cost'),2)+' + '+fmt(read('variableOM'),2)+' 원/kWh'],
    ['망 요금',s.tariffOn?[s.tarGen,s.tarCap,s.tarOther].map(v=>fmt(v,2)).join(' / ')+' 원/kWh':'미적용'],
    ['추가 거리비',fmt(s.fee,3)+' 원/kWh·100km'],['고정비',money(s.fixed)],
    ['총 도달량',mw(result.totalDelivered)],['선로 / 변압기 손실 변화',mw(result.lineLoss)+' / '+mw(result.trafoLoss)],
    ['미활용량',mw(result.waste)],['추정 순편익',money(result.net)],
    ...(flexSummary?[
      ['ESS 왕복효율',fmt(read('essRte'),2)+'%'],['ESS 순편익',flexSummary.ess?money(flexSummary.ess.net):'입력 확인 필요'],
      ['연산 이동 IT 에너지',mwh(flexSummary.compute.itMWh)],['연산 이동 순편익',money(flexSummary.compute.netBenefit)]
    ]:[])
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
  $('v-surplus').textContent=mw(read('surplus'));
  $('v-congestion').textContent=fmt(read('congestion'),0)+'%';
  $('tariff-fields').hidden=!$('tariffOn').checked;
  $('sensitivity-warning').hidden=read('overloadTolerance')<=0;
  if(!model)return;
  try {
    const s=scenario();
    const best=optimizeScenarios(s);screen=best.screen;result=best.result;sourceComparisons=best.alternatives;
    if(screen)model=screen.model;
    const requested=Number($('dispatchFocus').value);
    focusIndex=Number.isInteger(requested)&&requested>=0&&requested<4?requested:
      result.delivered.indexOf(Math.max(...result.delivered));
  } catch(e){$('status').textContent=e.message;return;}
  const s=scenario();
  $('m-surplus').textContent=mw(result.curtailed);
  $('m-delivered').textContent=mw(result.totalDelivered);
  $('m-loss').textContent=mw(result.lineLoss);
  $('m-waste').textContent=mw(result.waste);
  $('m-net').textContent=money(result.net);
  $('m-hours').textContent=fmt(s.hours)+'시간 기준';
  $('dest-results').innerHTML='<h3>수요지 대체 공급량</h3>'+CONSTRAINT_TARGETS.map((r,i)=>
    row(r.label,mw(result.delivered[i]))+'<div class="bar"><i style="width:'+Math.min(100,100*result.delivered[i]/Math.max(1,s.demands[i]))+'%"></i></div>').join('');
  $('cost-results').innerHTML='<h3>가치와 비용</h3>'+row('공급 가치',money(result.value))+
    row('추가 발전비',money(result.generation))+row('선로 이용비',money(result.transit))+
    row('별도 이용요금',money(result.tariff))+row('고정비',money(result.fixed))+row('추정 순편익',money(result.net),true);
  $('balance').textContent='전력 수지 · 투입 '+mw(result.source)+' = 도달 '+mw(result.totalDelivered)+
    ' + 추가 선로 손실 '+mw(result.lineLoss)+' + 추가 변압기 손실 '+mw(result.trafoLoss)+
    '. 손실은 기준 대비 증감이며 음수는 기존 손실 감소를 뜻합니다. 잉여전력 중 투입하지 않은 양은 최종 미활용량입니다.';
  $('map-surplus').textContent=mw(result.curtailed);
  $('map-source').textContent='투입 '+mw(result.source)+' · '+(screen?.sourceLabel??'자료 없음');
  $('map-dest-label').textContent=CONSTRAINT_TARGETS[focusIndex].label+' 대체 공급';
  $('map-metro').textContent=mw(result.delivered[focusIndex]);
  $('map-metro-share').textContent='전체 도달 중 '+fmt(100*result.delivered[focusIndex]/Math.max(1e-9,result.totalDelivered))+'%';
  renderConstraints();
  renderFlex(s);
  refreshFlow();
  drawBase();updateDetailValues();renderTable();renderMethod();
}
function setModel(m){
  validateModel(m);
  if(m.allocationBasis!=='thermal-down-v2'||!REGIONS.every(r=>m.regionalDownward?.[r]&&m.regionalStress?.[r]))
    throw Error('새 산정 방식으로 계통 JSON을 다시 생성하세요.');
  screens=Array.from({length:m.constraintScreen?.sourceModes?.length??1},(_,i)=>makeConstraintScreen(m,i)).filter(Boolean);
  screen=screens[0]??null;model=screen?.model??m;result=null;overrides={};selected=-1;page=0;visuals=[];particles=[];
  $('surplus').max=Math.max(6000,Math.ceil(model.sourceHeadroom/50)*50);
  $('status').textContent=screen?fmt(model.buses.length,0)+' 모선 · '+fmt(model.edges.filter(e=>e[2]===0).length,0)+' AC 선로':'새 계통 파일 생성 필요';
  $('empty').hidden=true;resetView();filterLines();showDetail();calculate();
}
function point(b){
  return [view.cx+(b[4]-view.lon)*view.scale+panX,view.cy-(b[3]-view.lat)*view.scale*1.2+panY];
}
function targetBuses(i){
  return model.buses.filter(b=>i===2?b[5]==='부산광역시':b[1]===REGIONS[i]);
}
function sourceBuses(){
  const label=screen?.sourceLabel;
  return model.buses.filter(b=>label&&label!=='호남 전체 비례'?b[5]===label:b[1]==='호남');
}
function refreshFlow(){
  visuals=[];particles=[];
  const mode=$('flowMode').value,threshold=Math.max(0,Math.min(10000,read('flowThreshold')));
  const legend=$('flow-legend');
  const item=(color,label)=>'<span><i class="flow-swatch" style="background:'+color+'"></i>'+label+'</span>';
  legend.innerHTML=(mode==='total'?item(flowColors.total,'기준 포함 총조류'):'')+
    item(flowColors.metro,CONSTRAINT_TARGETS[focusIndex].label+' 거래 기여')+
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
    if(result&&(region==='호남'||(focusIndex!==2&&region===REGIONS[focusIndex])))continue;
    const bs=model.buses.filter(b=>b[1]===region);if(!bs.length)continue;
    const pos=point([0,0,0,bs.reduce((a,b)=>a+b[3],0)/bs.length,bs.reduce((a,b)=>a+b[4],0)/bs.length]);
    c.strokeText(region,...pos);c.fillText(region,...pos);
  }
  if(result){
    for(const [region,label,color,side] of [
      ['호남',(screen?.sourceLabel??'호남')+' 투입 '+mw(result.source),'#236f73',-1],
      [REGIONS[focusIndex],CONSTRAINT_TARGETS[focusIndex].label+' 대체 '+mw(result.delivered[focusIndex]),flowColors.metro,1]
    ]){
      const bs=side===1?targetBuses(focusIndex):sourceBuses();if(!bs.length)continue;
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
    ' · 추가 '+mw(result.delta[selected])+' · '+CONSTRAINT_TARGETS[focusIndex].label+' 기여 '+mw(model.edges[selected][10+focusIndex]*result.delivered[focusIndex])+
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
for(const id of [...Object.keys(defaults),...Object.keys(flexDefaults),'peak','tariffOn','dispatchFocus',
  ...CONSTRAINT_TARGETS.flatMap((_,i)=>['bind'+i,'need'+i]),...CONSTRAINT_GROUPS.flatMap((_,i)=>['room'+i,'peakRoom'+i])])$(id).addEventListener('input',schedule);
$('flowMode').addEventListener('input',()=>{refreshFlow();drawBase();});
$('flowThreshold').addEventListener('input',()=>{refreshFlow();drawBase();});
$('reset-settings').onclick=()=>{
  for(const [id,v] of Object.entries(defaults))$(id).value=v;
  for(const [id,v] of Object.entries(flexDefaults))$(id).value=v;
  $('peak').checked=false;$('tariffOn').checked=true;
  $('dispatchFocus').value='0';
  CONSTRAINT_TARGETS.forEach((t,i)=>{$('bind'+i).checked=i===0;if(t.group>=0)$('need'+i).value=2500;});
  CONSTRAINT_GROUPS.forEach((_,i)=>{$('room'+i).value=1000;$('peakRoom'+i).value=1000;});
  $('flowMode').value='incremental';$('flowThreshold').value=5;refreshFlow();drawBase();
  $('valuePreset').value='peak16';$('fuelPreset').value='renewable';valueNote();
  overrides={};showDetail();schedule();
};
$('compare').onclick=()=>{
  if(!model){$('comparison').textContent='계통 파일을 먼저 여세요.';return;}
  const s=scenario();
  const rows=VALUE_PRESETS.filter(p=>p.value!==null).map(p=>{
    const r=optimizeScenarios({...s,price:p.value}).result;
    return row(p.label+'원/kWh',mw(r.totalDelivered)+' · '+money(r.net));
  });
  $('comparison').innerHTML='<p>현재 발전비와 망 요금을 유지한 비교입니다. 회피 연료비와 SMP는 대안 가치 기준입니다.</p>'+rows.join('');
};
$('sensitivity-example').onclick=()=>{$('overloadTolerance').value=2;schedule();};
$('run-flex-mix').onclick=()=>{
  if(!model){$('flex-mix-results').textContent='계통 파일을 먼저 여세요.';return;}
  if(scheduled){cancelAnimationFrame(scheduled);scheduled=0;calculate();}
  const button=$('run-flex-mix');
  button.disabled=true;$('flex-mix-results').textContent='배분 후보를 계산하고 있습니다.';
  requestAnimationFrame(()=>setTimeout(()=>{
    try{
      const mix=optimizeFlexMix(scenario());
      const rows=[['직접 송전',mix.direct],['ESS 후 송전',mix.ess],['연산 이동',mix.compute]];
      $('flex-mix-results').innerHTML='<div class="table-wrap"><table><thead><tr><th>배분</th><th>잉여 사용 MWh</th>'+
        '<th>공급·피크 절감 MWh</th><th>손실 MWh</th><th>순편익</th></tr></thead><tbody>'+
        rows.map(([label,r])=>'<tr><td>'+esc(label)+'</td><td>'+fmt(r.used,2)+'</td><td>'+fmt(r.relief,2)+
          '</td><td>'+(label==='연산 이동'?'해당 없음':fmt(r.loss,2))+'</td><td>'+money(r.net)+'</td></tr>').join('')+
        '</tbody></table></div>'+row('남은 잉여',mwh(mix.unused))+row('통합 추정 순편익',money(mix.net),true)+
        '<p class="muted">선택된 호남 투입 분포에서 직접 송전 예산 10분할과 ESS 예산 5분할 및 경계점을 탐색한 근사입니다.</p>';
      mixHasRun=true;
    }catch(e){$('flex-mix-results').textContent=e.message;}
    finally{button.disabled=false;}
  },0));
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
  if(location.hash==='#flex-strategies'&&!method)requestAnimationFrame(()=>$('flex-strategies').scrollIntoView());
  else window.scrollTo(0,0);
  if(!method)drawBase();
}
window.addEventListener('hashchange',changeView);
changeView();
requestAnimationFrame(animate);

