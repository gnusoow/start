import test from 'node:test';
import assert from 'node:assert/strict';
import {solveGrid,example,clone,validateGrid,capitalRecovery,candidateResults} from './model.js';
import {maximize} from './solver.js';
import {benchmarks,lineFromSpec,scenarios} from './reference-data.js';

const near=(a,b,t=1e-5)=>assert.ok(Math.abs(a-b)<t, a+' != '+b);
function twoBus(resistance=0){
  return {version:1,settings:{hours:1000,years:20,discount:0,maintenance:0},
    nodes:[{id:'A',name:'발전',x:100,y:100,generation:200,cost:20,demand:0,value:0},
      {id:'B',name:'수요',x:500,y:100,generation:0,cost:0,demand:200,value:100}],
    lines:[{id:'L1',from:'A',to:'B',capacity:100,reactance:.1,resistance,capital:0,planned:false,enabled:true}]};
}
test('simplex handles equalities and infeasibility',()=>{
  const s=maximize([[1,1],[-1,0],[0,-1]],[4,-1,-1],[3,2]);
  assert.equal(s.status,'optimal');near(s.value,11);
  assert.equal(maximize([[1],[-1]],[0,-1],[1]).status,'infeasible');
});
test('line limit and nodal balance constrain service',()=>{
  const r=solveGrid(twoBus());near(r.delivered,100);near(r.generation,100);near(r.lines.L1.flow,100);
  near(r.unserved,100);near(r.balance,0);
});
test('quadratic loss is supplied at both line endpoints',()=>{
  const r=solveGrid(twoBus(.01));near(r.lines.L1.loss,1);near(r.generation,100.5);
  near(r.delivered,99.5);near(r.balance,0);near(r.lossApproximationExcess,0);
});
test('disconnected demand remains unserved and uneconomic generation stays off',()=>{
  const g=twoBus();g.lines[0].enabled=false;near(solveGrid(g).delivered,0);
  g.lines[0].enabled=true;g.nodes[0].cost=200;near(solveGrid(g).delivered,0);
});
test('candidate evaluation includes annualized capital and does not mutate design',()=>{
  const g=twoBus();g.lines[0].capacity=20;
  g.lines.push({id:'L2',from:'A',to:'B',capacity:100,reactance:.1,resistance:0,capital:10,planned:true,enabled:false});
  const original=clone(g), rows=candidateResults(g);
  assert.ok(rows[0].benefit>0);assert.deepEqual(g,original);near(capitalRecovery(0,20),.05);
});
test('examples conserve power and reject invalid imports',()=>{
  for(const kind of Object.keys(scenarios)){
    const r=solveGrid(example(kind));near(r.balance,0,1e-4);
    for(const l of Object.values(r.lines))assert.ok(l.loading<=1.00001);
  }
  const invalid=example();invalid.nodes[0].id='__proto__';assert.throws(()=>validateGrid(invalid));
});
test('engineering values convert to the common power base',()=>{
  const p={lengthKm:100,voltageKV:345,currentKA:1.2,powerFactor:.95,rOhmKm:.037,xOhmKm:.367,costPerKm:32};
  const d=lineFromSpec(p);
  near(d.reactance,.367*100/1190.25);near(d.resistance,.037*100/1190.25);
  near(d.capital,3200);near(d.capacity,Math.round(Math.sqrt(3)*345*1.2*.95));
  const g=example();g.lines[0].capacity++;assert.throws(()=>validateGrid(g));
});
test('research scenario demand and costs are reproducible',()=>{
  const g=example(),d=Math.round(benchmarks.annualDemandTWh*1e6/8760*.02*1.5);
  assert.equal(g.nodes.reduce((s,n)=>s+n.demand,0),d);
  assert.equal(g.nodes.find(n=>n.id==='H').value,1673);
  assert.equal(g.nodes.find(n=>n.id==='D').cost,180.01);
  assert.equal(example('islands').lines.find(l=>l.id==='L5').enabled,false);
  const rows=candidateResults(g);assert.equal(rows.length,3);
});
