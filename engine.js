// Regional equivalent network. All powers in MW, impedances on a 1000 MVA base.
export const BASE = 1000;
export const NODES = [
  { name: '호남권', x: 300, y: 357, type: 'source' },
  { name: '충청권', x: 348, y: 259, type: 'sink' },
  { name: '수도권', x: 332, y: 133, type: 'sink' },
  { name: '강원권', x: 447, y: 146, type: 'transit' },
  { name: '영남권', x: 464, y: 329, type: 'sink' }
];
export const SINKS = [2, 1, 4];
export const MIX_DEFAULTS = {circuits:6, overheadR:.0315, overheadX:.390, cableR:.04, cableX:.12};
// Regional equivalents only. National route shares are a proxy, not line measurements.
export function calibrateLines(lines, record, config=MIX_DEFAULTS) {
  if(!record || record.kv!==345) throw Error('345 kV 전국 통계가 필요합니다.');
  const total=record.route.slice(0,3).reduce((a,v)=>a+(v||0),0);
  if(!(total>0 && config.circuits>=1 && config.overheadX>0 && config.cableX>0 &&
       config.overheadR>=0 && config.cableR>=0)) throw Error('보정값을 확인하세요.');
  const overhead=(record.route[0]||0)/total, cable=1-overhead;
  const zBase=345**2/BASE;
  return lines.map(l=>({...l,
    r:+((overhead*config.overheadR+cable*config.cableR)*l.km/(zBase*config.circuits)).toFixed(9),
    x:+((overhead*config.overheadX+cable*config.cableX)*l.km/(zBase*config.circuits)).toFixed(9)
  }));
}
export function defaultLines() {
  return [
    [0,1,2300,145,.0030,.080,30], [1,2,2200,165,.0035,.095,30],
    [0,4,1600,190,.0040,.110,30], [4,1,1700,155,.0032,.085,30],
    [4,3,1500,170,.0036,.100,30], [3,2,1800,155,.0030,.085,30],
    [1,3,1300,130,.0028,.090,30], [0,2,850,280,.0055,.160,30]
  ].map(([a,b,capacity,km,r,x,congestion], i) => ({ id:i+1,a,b,capacity,km,r,x,congestion }));
}
const sum = a => a.reduce((s,v) => s+v,0);
function inverse(m) {
  const n=m.length, a=m.map((row,i)=>[...row,...Array.from({length:n},(_,j)=>+(i===j))]);
  for(let j=0;j<n;j++) {
    let p=j;
    for(let i=j+1;i<n;i++) if(Math.abs(a[i][j])>Math.abs(a[p][j])) p=i;
    if(Math.abs(a[p][j])<1e-12) throw Error('계통이 분리되어 있습니다.');
    [a[p],a[j]]=[a[j],a[p]];
    const d=a[j][j]; for(let k=0;k<2*n;k++) a[j][k]/=d;
    for(let i=0;i<n;i++) if(i!==j) {
      const f=a[i][j]; for(let k=0;k<2*n;k++) a[i][k]-=f*a[j][k];
    }
  }
  return a.map(row=>row.slice(n));
}
export function makeNetwork(lines) {
  const n=NODES.length, B=Array.from({length:n},()=>Array(n).fill(0));
  for(const l of lines) {
    if(!(l.x>0 && l.r>=0 && l.capacity>=0 && l.km>=0 && l.congestion>=0 && l.congestion<=100)) throw Error('선로 입력값을 확인하세요.');
    const b=BASE/l.x;
    B[l.a][l.a]+=b; B[l.b][l.b]+=b; B[l.a][l.b]-=b; B[l.b][l.a]-=b;
  }
  // Node 0 is the slack and angle reference.
  const inv=inverse(B.slice(1).map(row=>row.slice(1)));
  const limits=lines.map(l=>l.capacity*(1-l.congestion/100));
  return function evaluate(delivered) {
    const demand=Array(n).fill(0);
    SINKS.forEach((node,i)=>demand[node]=delivered[i]);
    let loss=lines.map(()=>0), flow=lines.map(()=>0), converged=false;
    for(let iter=0;iter<40;iter++) {
      const allocated=Array(n).fill(0);
      lines.forEach((l,i)=>{ allocated[l.a]+=loss[i]/2; allocated[l.b]+=loss[i]/2; });
      const p=demand.map((d,i)=>-d-allocated[i]);
      const theta=[0,...inv.map(row=>sum(row.map((v,j)=>v*p[j+1])))];
      flow=lines.map(l=>BASE*(theta[l.a]-theta[l.b])/l.x);
      const next=flow.map((f,i)=>lines[i].r*f*f/BASE);
      const err=Math.max(...next.map((v,i)=>Math.abs(v-loss[i])));
      loss=next;
      if(!Number.isFinite(err) || err>1e12) break;
      if(err<1e-8) { converged=true; break; }
    }
    const totalLoss=sum(loss), totalDelivered=sum(delivered), source=totalDelivered+totalLoss;
    const loading=flow.map((f,i)=>(Math.abs(f)+loss[i]/2)/(limits[i]||1e-30));
    return { delivered:[...delivered], totalDelivered, source, totalLoss, flow, loss, limits, loading,
      feasible:converged && loading.every(v=>v<=1+1e-9), converged };
  };
}
export function economics(result, lines, s) {
  const k=1000*s.hours; // MW × hours to kWh
  const value=sum(result.delivered.map((v,i)=>v*(s.price+(i===0 && s.peak?s.premium:0))))*k;
  const generation=result.source*s.cost*k;
  const transit=sum(result.flow.map((v,i)=>Math.abs(v)*lines[i].km/100))*s.fee*k;
  const tariff=s.tariffOn?(result.source*s.tarGen+result.delivered.reduce((a,v,i)=>a+v*(i===0?s.tarCap:s.tarOther),0))*k:0;
  const fixed=result.source>1e-7?s.fixed:0;
  return {value,generation,transit,tariff,fixed,net:value-generation-transit-tariff-fixed};
}
export function optimize(lines,s) {
  const evaluate=makeNetwork(lines);
  const zero=evaluate([0,0,0]);
  let best={...zero,...economics(zero,lines,s),shares:[1,0,0]};
  function tryRay(w) {
    if(w.some(v=>v<0) || sum(w)<=0) return;
    w=w.map(v=>v/sum(w));
    let hi=Math.min(s.surplus,...w.map((v,i)=>v>1e-12?s.demands[i]/v:Infinity));
    if(!(hi>1e-8)) return;
    const at=t=>{
      const r=evaluate(w.map(v=>v*t));
      r.feasible=r.feasible && r.source<=s.surplus+1e-9;
      return r;
    };
    if(!at(hi).feasible) {
      let lo=0;
      for(let i=0;i<32;i++) { const mid=(lo+hi)/2; if(at(mid).feasible) lo=mid; else hi=mid; }
      hi=lo;
    }
    if(hi<1e-7) return;
    function score(t) {
      const r=at(t), e=economics(r,lines,s);
      if(r.feasible && e.net>best.net+1e-5) best={...r,...e,shares:w};
      return r.feasible?e.net:-Infinity;
    }
    score(hi);
    // Search the one-dimensional scale along this allocation.
    let lo=0, upper=hi;
    const g=(Math.sqrt(5)-1)/2;
    let a=upper-g*(upper-lo), b=lo+g*(upper-lo), fa=score(a), fb=score(b);
    for(let i=0;i<22;i++) {
      if(fa<fb) {lo=a; a=b; fa=fb; b=lo+g*(upper-lo); fb=score(b);}
      else {upper=b; b=a; fb=fa; a=upper-g*(upper-lo); fa=score(a);}
    }
  }
  // Search the demand allocation simplex, then refine around the best allocation.
  const n=12;
  for(let i=0;i<=n;i++) for(let j=0;j<=n-i;j++) tryRay([i/n,j/n,(n-i-j)/n]);
  for(const step of [.025,.008,.0025]) {
    const center=[...best.shares];
    for(let i=-2;i<=2;i++) for(let j=-2;j<=2;j++)
      tryRay([center[0]+i*step,center[1]+j*step,center[2]-(i+j)*step]);
  }
  return {...best, waste:Math.max(0,s.surplus-best.source), curtailed:s.surplus};
}
