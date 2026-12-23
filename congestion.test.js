import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeConstraintScreen,screenScenario,CONSTRAINT_TARGETS,CONSTRAINT_GROUPS} from './network-congestion.js';
import {optimizeNetwork,REGIONS} from './network-engine.js';

const fixture={schema:2,baseMva:100,destinations:REGIONS,sourceHeadroom:1000,
  buses:[['신중부','충청',765,36,127,'충청북도'],['신안성','수도권',765,37,127,'경기도']],
  edges:[[0,1,0,'metro',765,.01,.1,1000,10,100,0,0,0,0,0,.5,.2,0,0]],
  constraintScreen:{basis:'local-replacement-v1',loadMW:[300,100,90,80],downMW:[200,20,0,10]}};
test('screen rejects old data and excludes destinations without inbound evidence',()=>{
  assert.equal(makeConstraintScreen({...fixture,constraintScreen:null}),null);
  const c=makeConstraintScreen(fixture);
  assert.equal(c.groups[0].lines,1);
  assert.equal(c.model.edges[0][10],.5);
  assert.deepEqual(CONSTRAINT_TARGETS.map(t=>t.group),[0,-1,3,-1]);
  const s=screenScenario(c,CONSTRAINT_TARGETS.map(()=>({active:true,mw:500})),CONSTRAINT_GROUPS.map(()=>20));
  assert.deepEqual(s.demands,[200,0,0,0]);
  assert.equal(s.corridorLimits[0].maxIncreaseMW,20);
});
test('directional corridor limits constrain dispatch and preserve balance',()=>{
  const c=makeConstraintScreen(fixture);
  const s=screenScenario(c,[{active:true,mw:200}],CONSTRAINT_GROUPS.map(()=>20));
  const r=optimizeNetwork(c.model,{...s,surplus:500,congestion:0,price:100,cost:0,fee:0,hours:1,
    fixed:0,tariffOn:false,peak:false,premium:0});
  assert.ok(r.totalDelivered<=40+1e-6);
  assert.ok(r.totalDelivered>39);
  assert.ok(Math.abs(r.source-r.totalDelivered-r.lineLoss-r.trafoLoss)<1e-6);
});
test('an unchecked destination never receives a transfer',()=>{
  const c=makeConstraintScreen(fixture);
  assert.deepEqual(screenScenario(c,CONSTRAINT_TARGETS.map(()=>({active:false,mw:100})),[]).demands,[0,0,0,0]);
});
test('source alternatives use their own sensitivities and capacity',()=>{
  const m={...fixture,edges:[[...fixture.edges[0],.1,.2,.3,.4]],
    constraintScreen:{...fixture.constraintScreen,sourceModes:[
      {label:'전체',headroomMW:1000},{label:'전남',headroomMW:50}]}};
  const c=makeConstraintScreen(m,1);
  assert.equal(c.sourceLabel,'전남');
  assert.equal(c.model.sourceHeadroom,50);
  assert.equal(c.model.edges[0][10],.1);
  assert.equal(makeConstraintScreen(m,2),null);
});
test('local model respects group constraints and destination filtering',()=>{
  if(!fs.existsSync('grid-model.json'))return;
  const c=makeConstraintScreen(JSON.parse(fs.readFileSync('grid-model.json','utf8')));
  assert.ok(c&&c.groups[0].lines>0);
  const s=screenScenario(c,[{active:true,mw:2500},{active:true,mw:2500},{active:true,mw:2500},{active:true,mw:2500}],
    CONSTRAINT_GROUPS.map(()=>1000));
  assert.equal(s.demands[1],0);assert.equal(s.demands[3],0);
  const r=optimizeNetwork(c.model,{...s,overloadTolerance:2,surplus:2500,congestion:20,price:123.65,
    cost:0,fee:0,hours:4,fixed:0,tariffOn:true,tarGen:1.92,tarCap:2.44,tarOther:1.42,peak:false,premium:0});
  assert.ok(r.totalDelivered>0);
  c.groups.forEach((g,i)=>assert.ok(g.coefficients.reduce((v,h,j)=>v+h*r.delivered[j],0)<=1000+1e-5));
  assert.ok(r.flows.every((f,i)=>Math.abs(f)<=r.limits[i]+1e-6));
});
