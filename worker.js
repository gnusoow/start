import {simulate,recommend,makeRoute,annuity,evaluateRoutes,effectiveValue,pairHeadroom} from './gridflex-model.js';
self.onmessage=({data})=>{
  const {id,kind,state,options}=data;
  try{
    if(kind==='recommend')return self.postMessage({id,kind,result:recommend(state)});
    if(kind==='evaluate')return self.postMessage({id,kind,result:evaluateRoutes(state)});
    if(kind==='compare'){
      const base=simulate({...state,routes:[]});
      if(base.status!=='optimal')throw Error(base.message);
      const critical=pairHeadroom(state.origin,state.dest,state).index;
      const physical={...state,routes:[],corridor:state.corridor+options.lineMW,
        lineUpgrades:{...(state.lineUpgrades||{}),...(critical>=0?{[critical]:options.lineMW}:{})}};
      const ess=makeRoute('battery',state.origin,state.dest,options.essMW);
      Object.assign(ess,{storage:options.essMWh,idle:0,newCost:options.essCost,bmsCost:0,pcsCost:0,transport:0});
      const manual=simulate(state);
      const best=recommend(state);
      const variants=[
        ['기존 송전망',{...state,routes:[]},0],
        ['송전망 증설',physical,options.lineMW*options.lineCost],
        ['일반 ESS',{...state,routes:[ess]},0],
        ['가상망 수동',state,0],
        ...(best.status==='optimal'?[['가상망 최적',{...state,routes:best.routes.filter(r=>r.cap>1e-6)},0]]:[]),
        ['통합 구축',{...physical,routes:state.routes},options.lineMW*options.lineCost]
      ];
      const rows=[];
      for(const [name,s,extra] of variants){
        const r=name==='기존 송전망'?base:name==='가상망 수동'?manual:simulate(s);
        if(r.status!=='optimal'){rows.push({name,error:r.message||r.status});continue;}
        const totalNew=r.hours.reduce((a,h)=>a+h.newMW*state.days,0);
        const baseNew=base.hours.reduce((a,h)=>a+h.newMW*state.days,0);
        const value=Math.max(0,totalNew-baseNew)*effectiveValue(state)*1000/1e8+
          (base.annualWaste-r.annualWaste)*state.curtailValue*1000/1e8;
        const capex=r.capex+extra,net=value-(r.annualCostTotal-base.baselineCost+r.om)-(extra>0?options.lineMW*options.lineOM:0);
        const lead=extra>0?Math.min(state.years,options.lead):0,rate=state.discount/100;
        const factor=annuity(rate,state.years)-annuity(rate,lead);
        const before=name==='통합 구축'&&manual.status==='optimal'?manual.net:0;
        rows.push({name,capex,net,npv:-capex-r.lifecycleAdjustment+net*factor+before*annuity(rate,lead),newGWh:Math.max(0,totalNew-baseNew)/1000,lead});
      }
      return self.postMessage({id,kind,result:rows});
    }
    self.postMessage({id,kind,result:simulate(state)});
  }catch(error){self.postMessage({id,kind,error:error.message||String(error)});}
};
