import test from 'node:test';
import assert from 'node:assert/strict';
import {BASE,NODES,defaultLines,makeNetwork,optimize,economics,calibrateLines,MIX_DEFAULTS} from './engine.js';
import {TRANSMISSION_STATS} from './statistics.js';
const scenario=()=>({surplus:2500,hours:1,peak:true,premium:30,price:112.73,cost:20,fee:.3,fixed:0,
  tariffOn:true,tarGen:1.92,tarCap:2.44,tarOther:1.42,demands:[1800,650,700]});
const close=(a,b,t=1e-5)=>assert.ok(Math.abs(a-b)<t,`${a} ≠ ${b}`);
test('losses and nodal power balance',()=>{
  const lines=defaultLines(), r=makeNetwork(lines)([900,250,350]);
  assert.ok(r.converged);
  close(r.source,r.totalDelivered+r.totalLoss);
  const injections=Array(NODES.length).fill(0);
  lines.forEach((l,i)=>{
    close(r.loss[i],l.r*r.flow[i]**2/BASE);
    injections[l.a]+=r.flow[i]+r.loss[i]/2;
    injections[l.b]+=-r.flow[i]+r.loss[i]/2;
  });
  close(injections[0],r.source);
  [2,1,4].forEach((n,i)=>close(injections[n],-r.delivered[i]));
  close(injections[3],0);
});
test('optimization respects limits and accounting',()=>{
  const lines=defaultLines(), s=scenario(), r=optimize(lines,s);
  assert.ok(r.net>0 && r.feasible && r.source<=s.surplus+1e-6);
  assert.ok(r.loading.every(x=>x<=1+1e-8));
  r.delivered.forEach((v,i)=>assert.ok(v<=s.demands[i]+1e-6));
  close(r.curtailed,r.waste+r.totalDelivered+r.totalLoss);
  const e=economics(r,lines,s);
  close(r.net,e.value-e.generation-e.transit-e.tariff-e.fixed,.01);
});
test('zero surplus, unavailable lines and uneconomic supply choose no transfer',()=>{
  for(const mode of ['zero','blocked','cost']) {
    const lines=defaultLines(), s=scenario();
    if(mode==='zero') s.surplus=0;
    if(mode==='blocked') lines.forEach(l=>l.congestion=100);
    if(mode==='cost') s.cost=1000;
    const r=optimize(lines,s);
    close(r.source,0);close(r.net,0);close(r.waste,s.surplus);
  }
});
test('fixed cost can prevent dispatch and time scales variable costs',()=>{
  const lines=defaultLines(), s=scenario(), r=optimize(lines,s);
  close(economics(r,lines,{...s,hours:2}).net,2*r.net,.01);
  const no=optimize(lines,{...s,fixed:1e9});
  close(no.source,0);close(no.net,0);
});
test('source cap includes losses even when lines have spare capacity',()=>{
  const s={...scenario(),surplus:20}, r=optimize(defaultLines(),s);
  assert.ok(r.source<=20+1e-6);
  close(r.curtailed,r.waste+r.totalDelivered+r.totalLoss);
});
test('provided statistics calibrate equivalent impedances and preserve line limits',()=>{
  const rec=TRANSMISSION_STATS.find(r=>r.year===2025 && r.kv===345);
  const original=defaultLines(), lines=calibrateLines(original,rec,MIX_DEFAULTS);
  const share=rec.route[0]/rec.route.slice(0,3).reduce((a,b)=>a+(b||0),0);
  const expected=(share*.0315+(1-share)*.04)*lines[0].km/((345**2/BASE)*6);
  close(lines[0].r,expected,1e-9);
  assert.equal(lines[0].capacity,original[0].capacity);
  assert.ok(optimize(lines,scenario()).feasible);
  assert.throws(()=>calibrateLines(original,null));
});
