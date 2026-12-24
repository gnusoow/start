import test from 'node:test';
import assert from 'node:assert/strict';
import {GRID} from './grid-data.js';
import {REGIONS,TYPES,defaultState,scenarioState,makeRoute,technology,simulate,recommend,poster,annuity,edgeSensitivity,pairHeadroom,evaluateRoutes,effectiveValue} from './gridflex-model.js';
import {maximize} from './solver.js';

const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),`${a} != ${b}`);
test('포스터 입력에서 에너지와 할인 현금흐름을 계산한다',()=>{
  const r=poster({});near(r.available,80);near(r.used,40);near(r.newGWh,24);
  near(r.value,96);near(r.net,71);near(r.npv,322.5661806504439);near(r.payback,200/71);
  near(poster({discount:0}).npv,510);near(poster({surplus:0}).used,0);
});
test('선형계획 해와 불가능한 문제를 구분한다',()=>{
  const r=maximize([[1,1],[1,0],[0,1]],[4,2,3],[3,2]);
  assert.equal(r.status,'optimal');near(r.value,10);
  assert.equal(maximize([[1],[-1]],[1,-2],[1]).status,'infeasible');
});
test('기준 송전과 병목, 출력제어가 수지에 맞는다',()=>{
  const r=simulate(defaultState());assert.equal(r.status,'optimal');
  near(r.hours[12].base.p,50);near(r.hours[12].curtailed,50);
  near(r.hours[12].loss,1);near(r.annualWaste,40000);near(r.annualNew,0);
});
test('여섯 기술을 각각 구축하고 시간·물리 한도를 지킨다',()=>{
  for(const t of TYPES){
    const s=defaultState();s.routes=[makeRoute(t.id,s.origin,s.dest,10)];
    const r=simulate(s);assert.equal(r.status,'optimal',t.id);
    for(const h of r.hours){
      assert.ok(h.inputs[0]>=-1e-6&&h.inputs[0]<=10+1e-6);
      for(const region of REGIONS)assert.ok(h.sourceUse[region]<=h.regions[region].surplus+1e-5);
      assert.ok(h.newMW<=h.regions[s.dest].new+1e-6);
    }
    assert.ok(Number.isFinite(r.npv));
  }
});
test('여러 경로가 같은 잉여와 기존 부하를 중복 사용하지 않는다',()=>{
  const s=defaultState();s.routes=TYPES.map(t=>makeRoute(t.id,s.origin,s.dest,30));
  const r=simulate(s);assert.equal(r.status,'optimal');
  for(const h of r.hours){
    assert.ok(h.sourceUse[s.origin]<=h.regions[s.origin].surplus+1e-5);
    assert.ok(h.shifted<=h.regions[s.dest].existing+1e-5);
    assert.ok(h.curtailed>=-1e-6);
  }
  assert.ok(r.warnings.some(w=>w.includes('예산')));
});
test('모든 지역의 잉여가 0이면 신규 대체와 충전도 0이다',()=>{
  const s=defaultState();s.regions[s.origin].renew=200;
  s.routes=TYPES.map(t=>makeRoute(t.id,s.origin,s.dest,10));
  const r=simulate(s);assert.equal(r.status,'optimal');near(r.annualNew,0);near(r.annualShift,0);
  near(r.hours.flatMap(h=>h.inputs).reduce((a,b)=>a+b,0),0);
});
test('기술의 지연, 효율, 승인과 물질 한도가 계산에 반영된다',()=>{
  const c=makeRoute('compute');c.latency=3600000;c.deadline=.1;near(technology(c).factor,0);
  const a=makeRoute('logistics');const before=technology(a).factor;a.distance=1000;assert.ok(technology(a).factor<before);
  const t=makeRoute('thermal');t.mass=0;near(technology(t).max,0);
  const sw=makeRoute('swap');sw.approved=0;near(technology(sw).factor,0);
  const s=defaultState();s.routes=[makeRoute('industry',s.origin,s.dest,10)];
  s.routes[0].delay=5;const r=simulate(s);
  for(let h=0;h<5;h++)near(r.hours[h].outputs[0],0);
});
test('배터리는 충전 후에만 방전하고 저장 한도와 수명을 반영한다',()=>{
  const s=defaultState();s.corridor=100;s.peakStart=17;s.regions[s.dest].existing=0;
  const b=makeRoute('battery',s.origin,s.dest,50);Object.assign(b,{storage:300,soh:100,soc:100,life:3,residual:10});
  s.routes=[b];const r=simulate(s);assert.equal(r.status,'optimal');
  assert.ok(r.annualNew>0);assert.ok(r.lifecycleAdjustment>0);
  let soc=0;for(const h of r.hours){assert.ok(h.discharge[0]/.95<=soc+1e-5);
    soc+=h.charge[0]*.95-h.discharge[0]/.95;near(soc,h.soc[0]);assert.ok(soc<=300+1e-5);}
  near(soc,0);
});
test('운송 배터리는 도착 지연을 적용하고 계통 배터리는 선로 한도를 지킨다',()=>{
  const s=defaultState();s.corridor=0;const b=makeRoute('battery',s.origin,s.dest,20);
  Object.assign(b,{transport:0,storage:100,soh:100,soc:100});s.routes=[b];
  let r=simulate(s);near(r.annualNew,0);
  b.transport=1;b.delay=3;s.corridor=50;r=simulate(s);
  for(let h=0;h<3;h++)near(r.hours[h].outputs[0],0);
});
test('선형화 선로 조류가 모든 선로의 시나리오 한도 안에 있다',()=>{
  const s=defaultState();s.corridor=5000;s.routes=[makeRoute('compute',s.origin,s.dest,20)];
  const r=simulate(s);assert.equal(r.status,'optimal');assert.ok(pairHeadroom(s.origin,s.dest,s).mw>0);
  for(const h of r.hours)for(let i=0;i<GRID.edges.length;i++){
    const e=GRID.edges[i],base=e[8]*s.baseScale/100;
    const f=base+h.flows.reduce((a,p)=>a+edgeSensitivity(e,p.a,p.b)*p.mw,0);
    const lim=Math.abs(base)+Math.max(0,e[7]-Math.abs(base))*(s.lineOverrides[i]??s.availability)/100;
    assert.ok(Math.abs(f)<=lim+1e-4,`line ${i}`);
  }
});
test('추천은 예산을 지키고 적용 후 같은 손익을 재현한다',()=>{
  const s=defaultState(),r=recommend(s);assert.equal(r.status,'optimal');
  assert.ok(r.capex<=s.budget+1e-5);
  const applied=simulate({...s,routes:r.routes.filter(v=>v.cap>1e-6)});
  near(r.npv,applied.npv);near(r.capex,applied.capex);near(r.annualNew,applied.annualNew);
  const restricted=recommend({...s,budget:0});assert.equal(restricted.status,'optimal');near(restricted.capex,0);
});
test('목표 투자비 최소화는 불가능 목표를 표시한다',()=>{
  const s={...defaultState(),objective:'target',target:10000};
  assert.equal(recommend(s).status,'infeasible');
});
test('시나리오와 관점 변경 및 단독 평가가 결과에 반영된다',()=>{
  const s=scenarioState('gpu');assert.equal(s.routes[0].newCost,152.5);
  assert.notEqual(simulate(s).npv,simulate({...s,routes:[]}).npv);
  const r=evaluateRoutes(s);assert.equal(r.length,1);assert.ok(Number.isFinite(r[0].maxCapex));
  near(annuity(0,10),10);
  near(effectiveValue({...s,dcShare:0,industryValue:123}),123);
});
