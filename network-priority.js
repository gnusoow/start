// 2025 provincial electricity sales, GWh, aggregated by region.
export const ANNUAL_DEMAND = {수도권:222798.827,충청:91466.341,영남:148051.772,강원:16427.302};
// 2025 generation, TWh, rounded provincial figures aggregated by region.
export const ANNUAL_GENERATION = {수도권:135.0,충청:116.4,영남:222.6,강원:28.8};
export function rankRegions(regions, stress, options={}) {
  const eligible=regions.map((region,index)=>({region,index}));
  const gaps=Object.fromEntries(eligible.map(r=>[r.region,
    Math.max(0,(ANNUAL_DEMAND[r.region]||0)/1000-(ANNUAL_GENERATION[r.region]||0))]));
  const maxDemand=Math.max(1,...eligible.map(r=>ANNUAL_DEMAND[r.region]||0));
  const maxGap=Math.max(1e-9,...Object.values(gaps));
  const days=options.days??365, counts=options.counts??[];
  const observed=!!options.useObserved&&eligible.every(r=>
    Number.isInteger(counts[r.index])&&counts[r.index]>=0&&counts[r.index]<=days);
  const weight=Math.max(0,Math.min(1,options.weight??.65));
  return eligible.map(r=>{
    const s=stress?.[r.region], ratio=s?.lines>0?s.high/s.lines:0;
    const pressure=observed?counts[r.index]/days:ratio;
    const demand=ANNUAL_DEMAND[r.region]||0;
    const importProxy=gaps[r.region], demandIndex=.5*demand/maxDemand+.5*importProxy/maxGap;
    return {...r,demand,importProxy,demandIndex,ratio,pressure,observed,
      score:weight*demandIndex+(1-weight)*pressure};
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
