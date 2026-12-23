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
  // Always optimize all destinations together. Focus changes the display only.
  const result=optimize(model,scenario,overrides);
  const requested=Number(mode);
  const focusIndex=mode!=='auto'&&Number.isInteger(requested)&&requested>=0&&requested<scenario.demands.length
    ?requested:(rank.find(r=>result.delivered[r.index]>1e-6)?.index??rank[0]?.index??0);
  return {result,focusIndex};
}
