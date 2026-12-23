// Regional annual consumption, GWh, from KEEI 2024 provincial statistics.
export const ANNUAL_DEMAND = {수도권:219618,충청:91926,영남:150828,강원:16688};
export function rankRegions(regions, stress, options={}) {
  const eligible=regions.map((region,index)=>({region,index}))
    .filter(r=>!(options.excludeMetro&&r.index===0));
  const maxDemand=Math.max(1,...eligible.map(r=>ANNUAL_DEMAND[r.region]||0));
  const days=options.days??365, counts=options.counts??[];
  const observed=!!options.useObserved&&eligible.every(r=>
    Number.isInteger(counts[r.index])&&counts[r.index]>=0&&counts[r.index]<=days);
  const weight=Math.max(0,Math.min(1,options.weight??.65));
  return eligible.map(r=>{
    const s=stress?.[r.region], ratio=s?.lines>0?s.high/s.lines:0;
    const pressure=observed?counts[r.index]/days:ratio;
    const demand=ANNUAL_DEMAND[r.region]||0;
    return {...r,demand,ratio,pressure,observed,score:weight*demand/maxDemand+(1-weight)*pressure};
  }).sort((a,b)=>b.score-a.score||b.demand-a.demand||a.index-b.index);
}

export function dispatchPriority(model,scenario,overrides,rank,mode,optimize) {
  if(mode==='all'){
    const result=optimize(model,scenario,overrides);
    return {result,skipped:[],focusIndex:rank.find(r=>result.delivered[r.index]>1e-6)?.index??rank[0]?.index??0};
  }
  const candidates=mode==='auto'?rank.map(r=>r.index):[Number(mode)];
  const skipped=[];
  for(const i of candidates){
    if(!Number.isInteger(i)||i<0||i>=scenario.demands.length)continue;
    const result=optimize(model,{...scenario,demands:scenario.demands.map((v,j)=>i===j?v:0)},overrides);
    if(result.totalDelivered>1e-6)return {result,focusIndex:i,skipped};
    skipped.push(i);
  }
  const result=optimize(model,{...scenario,demands:scenario.demands.map(()=>0)},overrides);
  return {result,focusIndex:candidates[0]??0,skipped};
}
