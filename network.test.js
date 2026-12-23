import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validateModel,optimizeNetwork,REGIONS} from './network-engine.js';
import {VALUE_PRESETS,FUEL_PRESETS} from './network-economics.js';
import {flowParts} from './network-flow-view.js';
import {rankRegions,dispatchPriority,ANNUAL_DEMAND} from './network-priority.js';

const model={schema:2,baseMva:100,destinations:REGIONS,sourceHeadroom:1000,
  buses:[['A','호남',345,35,127],['B','수도권',345,37,127]],
  edges:[[0,1,0,'test',345,.01,.1,100,10,20,.6,.4,.3,.1,0]]};
const scenario={surplus:100,congestion:0,demands:[100,100,100,100],price:100,
  premium:10,peak:true,cost:20,fee:.3,hours:4,tariffOn:false,tarGen:1.92,
  tarCap:2.44,tarOther:1.42,fixed:0};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6, a+' != '+b);
test('map flow separates metropolitan contribution and filters small flows',()=>{
  const e=[0,1,0,'test',345,.01,.1,100,10,20,.6,-.4,.2];
  const parts=flowParts(e,4,[10,5,0],'incremental',1);
  near(parts[0].value,6); near(parts[1].value,-2);
  assert.equal(flowParts(e,4,[10,5,0],'focus',7).length,0);
  near(flowParts(e,4,[10,5,0],'total',1)[0].value,24);
});
test('regional ranking distinguishes observed days from static stress',()=>{
  const stress=Object.fromEntries(REGIONS.map(r=>[r,{lines:100,high:10}]));
  assert.equal(rankRegions(REGIONS,stress)[0].region,'수도권');
  assert.equal(rankRegions(REGIONS,stress)[0].importProxy>0,true);
  const ranks=rankRegions(REGIONS,stress,{weight:0,useObserved:true,days:366,counts:[1,2,3,100]});
  assert.equal(ranks[0].region,'강원');assert.equal(ranks[0].observed,true);
  assert.equal(rankRegions(REGIONS,stress,{useObserved:true,counts:[1,2]} )[0].observed,false);
  assert.equal(ANNUAL_DEMAND['영남'],148051.772);
});
test('priority bonus changes the objective without becoming financial benefit',()=>{
  const r=optimizeNetwork(model,{...scenario,priorityWeights:[1,0,0,0],priorityValue:30});
  near(r.objective,r.net+r.priorityBonus);
  near(r.priorityBonus,r.delivered[0]*scenario.hours*1000*30);
  assert.ok(r.net>=-1e-5);
});
test('display selection never restricts regional optimization',()=>{
  const rank=rankRegions(REGIONS,{}), result={delivered:[0,4,6,0]};
  for(const mode of ['auto','0','1','2','3']){
    let calls=0;
    const out=dispatchPriority(model,scenario,{},rank,mode,(_,s)=>{
      calls++;assert.deepEqual(s.demands,scenario.demands);return result;
    });
    assert.equal(calls,1);assert.equal(out.result,result);
    if(mode!=='auto')assert.equal(out.focusIndex,Number(mode));
  }
});
test('economic presets have unique identifiers and nonnegative values',()=>{
  for(const list of [VALUE_PRESETS,FUEL_PRESETS]){
    assert.equal(new Set(list.map(p=>p.id)).size,list.length);
    assert.ok(list.every(p=>p.value===null||p.value>=0));
  }
  assert.equal(VALUE_PRESETS.find(p=>p.id==='peak16').value,123.65);
  assert.equal(FUEL_PRESETS.find(p=>p.id==='renewable').value,0);
});
test('rejects invalid model',()=>assert.throws(()=>validateModel({...model,schema:0})));
test('balances power and respects line and source limits',()=>{
  const r=optimizeNetwork(model,scenario);
  assert.ok(r.net>0);near(r.source,r.totalDelivered+r.lineLoss+r.trafoLoss);
  near(r.curtailed,r.source+r.waste);
  assert.ok(r.source<=100+1e-6);
  r.flows.forEach((f,i)=>assert.ok(Math.abs(f)<=r.limits[i]+1e-6));
  near(r.net,r.value-r.generation-r.transit-r.tariff-r.fixed);
});
test('can choose no transfer',()=>{
  for(const s of [{...scenario,surplus:0},{...scenario,price:0,premium:0,cost:200}])
    near(optimizeNetwork(model,s).source,0);
});
test('per-line reservation limits transfers',()=>{
  const r=optimizeNetwork(model,scenario,{0:100});
  near(r.source,0);
});
test('existing overload cannot be worsened',()=>{
  const m={...model,edges:[[0,1,0,'test',345,.01,.1,10,10,20,.6,.4,.3,.1,0]]};
  near(optimizeNetwork(m,scenario).source,0);
});
if(fs.existsSync('grid-model.json'))test('local model balance and all branch limits',()=>{
  const m=JSON.parse(fs.readFileSync('grid-model.json','utf8'));
  const r=optimizeNetwork(m,{...scenario,surplus:2500,congestion:20,demands:[1800,650,700,300],price:120.39,premium:30});
  assert.ok(r.net>=0);near(r.source,r.totalDelivered+r.lineLoss+r.trafoLoss);
  r.flows.forEach((f,i)=>assert.ok(Math.abs(f)<=r.limits[i]+1e-5));
});
if(fs.existsSync('grid-model.json'))test('screened regional caps use load and downward headroom',()=>{
  const m=JSON.parse(fs.readFileSync('grid-model.json','utf8'));
  assert.equal(m.allocationBasis,'thermal-down-v2');
  assert.ok(m.sourceHeadroom>0);
  for(const region of REGIONS){
    const c=m.regionalDownward[region];
    assert.ok(c.matched>=c.eligible&&c.eligible>0);
    near(c.capMW,Math.min(c.loadMW,c.downMW));
  }
});
