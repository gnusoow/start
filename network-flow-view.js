// Display components of the linear incremental flow, in MW.
export function flowParts(edge, delta, delivered, mode='incremental', threshold=5, focus=0) {
  const metro=edge[10+focus]*delivered[focus];
  const other=delivered.reduce((sum,v,j)=>sum+(j===focus?0:edge[10+j]*v),0);
  let parts;
  if(mode==='focus') parts=[{value:metro,type:'metro'}];
  else if(mode==='total') parts=[{value:edge[9]+delta,type:'total'},{value:metro,type:'metro'}];
  else parts=[{value:metro,type:'metro'},{value:other,type:'other'}];
  return parts.filter(p=>Math.abs(p.value)>=Math.max(0.001,threshold));
}
