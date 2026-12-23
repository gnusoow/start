// Display components of the linear incremental flow, in MW.
export function flowParts(edge, delta, delivered, mode='incremental', threshold=5) {
  const metro=edge[10]*delivered[0];
  const other=edge[11]*delivered[1]+edge[12]*delivered[2];
  let parts;
  if(mode==='metro') parts=[{value:metro,type:'metro'}];
  else if(mode==='total') parts=[{value:edge[9]+delta,type:'total'},{value:metro,type:'metro'}];
  else parts=[{value:metro,type:'metro'},{value:other,type:'other'}];
  return parts.filter(p=>Math.abs(p.value)>=Math.max(0.001,threshold));
}
