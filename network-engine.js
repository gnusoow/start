// Offline incremental DC sensitivity model. Powers are MW, impedances are pu.
export const REGIONS = ['수도권', '충청', '영남', '강원'];
export function validateModel(m) {
  if (!m || m.schema !== 2 || m.baseMva !== 100 || !Array.isArray(m.buses) ||
      !Array.isArray(m.edges) || !Number.isFinite(m.sourceHeadroom) || m.sourceHeadroom <= 0 ||
      !Array.isArray(m.destinations) || m.destinations.join() !== REGIONS.join()) throw Error('지원하지 않는 계통 파일입니다.');
  for (const b of m.buses) if (!Array.isArray(b) || b.length < 5 ||
      !b.slice(2,5).every(Number.isFinite)) throw Error('모선 좌표를 확인하세요.');
  for (const e of m.edges) if (!Array.isArray(e) || e.length < 15 ||
      !Number.isInteger(e[0]) || e[0]<0 || e[0]>=m.buses.length ||
      !Number.isInteger(e[1]) || e[1]<0 || (e[2]===0 && e[1]>=m.buses.length) ||
      ![0,1,2].includes(e[2]) || ![4,5,6,7,8,9,10,11,12,13,14].every(i=>Number.isFinite(e[i])) ||
      e[7]<0 || e[8]<0) throw Error('선로 자료 형식을 확인하세요.');
  return m;
}

export function optimizeNetwork(m, s, overrides={}) {
  validateModel(m);
  const E=m.edges, base=m.baseMva, demands=s.demands.map(v=>Math.max(0,v));
  const budget=Math.max(0,Math.min(s.surplus,m.sourceHeadroom));
  // Congestion reserves a fraction of remaining headroom. Existing overloads
  // may be relieved, but their absolute flow cannot increase.
  const limits=E.map((e,i)=>{
    const f=Math.abs(e[9]), c=Math.max(0,Math.min(100,overrides[i]??s.congestion))/100;
    // Optional what-if tolerance applies only to branches already above rating.
    const tolerance=f>e[7]?e[7]*Math.max(0,Math.min(100,s.overloadTolerance??0))/100:0;
    return f+tolerance+Math.max(0,e[7]-f)*(1-c);
  });
  const factors=REGIONS.map((_,i)=>s.price+(i===0&&s.peak?s.premium:0));
  const weights=REGIONS.map((_,i)=>Math.max(0,Math.min(1,s.priorityWeights?.[i]??0)));
  const priorityValue=Math.max(0,s.priorityValue??0);
  const genUnit=s.cost+(s.tariffOn?s.tarGen:0);
  const destUnit=REGIONS.map((_,i)=>s.tariffOn?(i===0?s.tarCap:s.tarOther):0);
  const hours=Math.max(0,s.hours), scale=1000*hours;
  let best={net:0,objective:0,priorityBonus:0,source:0,delivered:REGIONS.map(()=>0),totalDelivered:0,loss:0,lineLoss:0,trafoLoss:0,
    value:0,generation:0,transit:0,tariff:0,fixed:0,shares:[1,0,0,0]};
  function ray(w) {
    if (w.some(v=>v < -1e-10)) return;
    w=w.map(v=>Math.max(0,v));
    const total=w.reduce((a,b)=>a+b,0); if (!total) return;
    w=w.map(v=>v/total);
    let hi=Math.min(...w.map((v,i)=>v>1e-12?demands[i]/v:Infinity));
    if (!(hi>0) || !budget) return;
    let A=0,B=0,fee=0;
    for(let i=0;i<E.length;i++) {
      const e=E[i], h=w.reduce((sum,v,j)=>sum+v*e[10+j],0), f=e[9];
      if(h>1e-12) hi=Math.min(hi,(limits[i]-f)/h);
      if(h< -1e-12) hi=Math.min(hi,(-limits[i]-f)/h);
      A+=2*e[5]*f*h/base; B+=e[5]*h*h/base;
      if(e[2]===0) fee+=Math.abs(h)*e[8]/100*s.fee;
    }
    if (!(hi>1e-9)) return;
    const source=t=>(1+A)*t+B*t*t;
    // An active corridor may increase in its stated direction only up to its scenario headroom.
    for(const c of s.corridorLimits??[]) {
      const h=w.reduce((sum,v,j)=>sum+v*(c.coefficients[j]??0),0);
      if(h>1e-12)hi=Math.min(hi,Math.max(0,c.maxIncreaseMW)/h);
    }
    if(!(hi>1e-9))return;
    if(1+A<=0 || B< -1e-9) return;
    if(source(hi)>budget) {
      let lo=0,up=hi;
      for(let i=0;i<45;i++){const mid=(lo+up)/2;if(source(mid)<=budget)lo=mid;else up=mid;}
      hi=lo;
    }
    const valueUnit=w.reduce((a,v,i)=>a+v*factors[i],0);
    const bonusUnit=priorityValue*w.reduce((a,v,i)=>a+v*weights[i],0);
    const tariffUnit=w.reduce((a,v,i)=>a+v*destUnit[i],0);
    const linear=(valueUnit-tariffUnit-fee-(1+A)*genUnit)*scale;
    const quadratic=B*genUnit*scale;
    const weightedLinear=linear+bonusUnit*scale;
    const candidates=[hi];
    if(quadratic>0) {
      candidates.push(Math.max(0,Math.min(hi,weightedLinear/(2*quadratic))));
      const disc=linear*linear-4*quadratic*s.fixed;
      if(disc>=0)for(const root of [(linear-Math.sqrt(disc))/(2*quadratic),(linear+Math.sqrt(disc))/(2*quadratic)])
        if(root>0&&root<=hi)candidates.push(root);
    } else if(linear>0&&s.fixed>0&&s.fixed/linear<=hi)candidates.push(s.fixed/linear);
    for(const t of candidates) {
      if(t<=1e-9) continue;
      const src=source(t), value=t*valueUnit*scale, generation=src*s.cost*scale;
      const transit=t*fee*scale, tariff=(src*(s.tariffOn?s.tarGen:0)+t*tariffUnit)*scale;
      const fixed=s.fixed, net=value-generation-transit-tariff-fixed;
      const priorityBonus=t*bonusUnit*scale, objective=net+priorityBonus;
      // Do not accept a financially loss-making transfer solely for the score.
      if(net>=-1e-5&&objective>best.objective+1e-5) best={net,objective,priorityBonus,source:src,delivered:w.map(v=>v*t),totalDelivered:t,
        loss:src-t,lineLoss:0,trafoLoss:0,value,generation,transit,tariff,fixed,shares:[...w]};
    }
  }
  const n=10;
  function grid(prefix,left) {
    if(prefix.length===REGIONS.length-1){ray([...prefix,left].map(v=>v/n));return;}
    for(let i=0;i<=left;i++)grid([...prefix,i],left-i);
  }
  grid([],n);
  for(const step of [.025,.008,.0025]) {
    const c=[...best.shares];
    for(let i=0;i<c.length;i++)for(let j=i+1;j<c.length;j++)for(let k=-2;k<=2;k++){
      const w=[...c];w[i]+=k*step;w[j]-=k*step;ray(w);
    }
  }
  const flows=[],delta=[],loading=[];
  for(let i=0;i<E.length;i++) {
    const e=E[i], d=best.delivered.reduce((sum,v,j)=>sum+v*e[10+j],0);
    const f=e[9]+d, loss=e[5]*(f*f-e[9]*e[9])/base;
    if(e[2]===0) best.lineLoss+=loss; else best.trafoLoss+=loss;
    flows.push(f); delta.push(d); loading.push(e[7]>0?Math.abs(f)/e[7]:0);
  }
  return {...best,flows,delta,loading,limits,curtailed:s.surplus,
    waste:Math.max(0,s.surplus-best.source),budget};
}
