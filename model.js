import { maximize } from './solver.js';

export const BASE_MVA=100;
export const LIMITS={nodes:18,lines:36};
export const clone=x=>JSON.parse(JSON.stringify(x));
const node=(id,name,x,y,generation,cost,demand,value)=>({id,name,x,y,generation,cost,demand,value});
const line=(id,from,to,capacity,reactance,resistance,capital,planned=false,enabled=true)=>
  ({id,from,to,capacity,reactance,resistance,capital,planned,enabled});

export function example(kind='bottleneck') {
  const nodes=[
    node('A','A 발전',115,275,1100,45,0,0),
    node('B','B 발전',305,100,350,65,0,0),
    node('C','C 중계',365,295,0,0,0,0),
    node('D','D 수요',620,120,0,0,450,155),
    node('E','E 수요',840,310,0,0,600,180),
    node('F','F 수요',565,465,100,95,250,135)
  ];
  const lines=[
    line('L1','A','C',550,.12,.012,0),
    line('L2','A','B',350,.15,.015,0),
    line('L3','B','D',300,.16,.012,0),
    line('L4','C','D',220,.18,.018,0),
    line('L5','C','F',250,.16,.016,0),
    line('L6','F','E',180,.17,.017,0),
    line('L7','D','E',280,.13,.013,0),
    line('L8','C','E',400,.14,.014,180,true,false),
    line('L9','B','F',220,.20,.018,105,true,false)
  ];
  if(kind==='islands') {
    lines.find(l=>l.id==='L6').enabled=false;
    lines.find(l=>l.id==='L7').enabled=false;
    lines.find(l=>l.id==='L8').capital=110;
  }
  if(kind==='low-demand') {
    nodes.find(n=>n.id==='E').demand=220;
    nodes.find(n=>n.id==='D').demand=250;
    nodes.find(n=>n.id==='F').demand=100;
    lines.find(l=>l.id==='L8').capital=240;
  }
  return {version:1,nodes,lines,settings:{hours:1500,years:30,discount:5,maintenance:1.5}};
}

export function validateGrid(g) {
  if(!g || g.version!==1 || !Array.isArray(g.nodes) || !Array.isArray(g.lines) ||
    g.nodes.length<1 || g.nodes.length>LIMITS.nodes || g.lines.length>LIMITS.lines) throw Error('지원하지 않는 가상망 형식 또는 설비 수입니다.');
  const ids=new Set(), lids=new Set();
  const range=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
  const validId=v=>typeof v==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(v);
  for(const n of g.nodes) {
    if(!n || !validId(n.id)||ids.has(n.id)||typeof n.name!=='string'||!n.name.trim()||n.name.length>40 ||
      !range(n.x,25,975)||!range(n.y,25,535)||!range(n.generation,0,10000)||!range(n.demand,0,10000)||
      !range(n.cost,0,5000)||!range(n.value,0,5000)) throw Error('모선의 이름이나 수치를 확인하세요.');
    ids.add(n.id);
  }
  for(const l of g.lines) {
    if(!l || !validId(l.id)||lids.has(l.id)||!ids.has(l.from)||!ids.has(l.to)||l.from===l.to||
      !range(l.capacity,1,10000)||!range(l.reactance,.01,2)||!range(l.resistance,0,1)||
      !range(l.capital,0,100000)||typeof l.planned!=='boolean'||typeof l.enabled!=='boolean')
      throw Error('선로의 연결이나 수치를 확인하세요.');
    lids.add(l.id);
  }
  const s=g.settings;
  if(!s||!range(s.hours,0,8760)||!range(s.years,1,100)||!range(s.discount,0,50)||!range(s.maintenance,0,30))
    throw Error('경제성 설정을 확인하세요.');
  return g;
}

export function capitalRecovery(ratePercent,years) {
  const r=ratePercent/100;
  return r===0?1/years:r/(1-Math.pow(1+r,-years));
}

// DC power flow with piecewise linear quadratic losses. Half of each line loss
// is assigned to each endpoint. Each connected component has its own angle reference.
export function solveGrid(grid) {
  validateGrid(grid);
  const nodes=grid.nodes, index=new Map(nodes.map((n,i)=>[n.id,i]));
  const lines=grid.lines.filter(l=>l.enabled);
  const adjacency=nodes.map(()=>[]);
  for(const l of lines) {const a=index.get(l.from),b=index.get(l.to);adjacency[a].push(b);adjacency[b].push(a);}
  const refs=new Set(),seen=new Set();
  for(let i=0;i<nodes.length;i++) if(!seen.has(i)) {
    refs.add(i);const queue=[i];seen.add(i);
    for(let q=0;q<queue.length;q++) for(const j of adjacency[queue[q]]) if(!seen.has(j)){seen.add(j);queue.push(j);}
  }
  let size=0;
  const gen=nodes.map(()=>size++), served=nodes.map(()=>size++);
  const angles=nodes.map((_,i)=>refs.has(i)?null:[size++,size++]);
  const lossVars=lines.map(()=>size++);
  const vector=()=>new Float64Array(size);
  const add=(a,b,f=1)=>{for(let j=0;j<size;j++)a[j]+=f*b[j];return a;};
  const unit=(i,v=1)=>{const a=vector();a[i]=v;return a;};
  const neg=a=>Float64Array.from(a,v=>-v);
  const A=[],bounds=[],objective=vector();
  const le=(a,b)=>{A.push(a);bounds.push(b);};
  const eq=(a,b)=>{le(a,b);le(neg(a),-b);};
  const balance=nodes.map((_,i)=>{
    const v=unit(gen[i]);v[served[i]]=-1;return v;
  });
  nodes.forEach((n,i)=>{
    le(unit(gen[i]),n.generation);le(unit(served[i]),n.demand);
    objective[gen[i]]=-n.cost;objective[served[i]]=n.value;
  });
  function angleExpr(i,scale,v) {
    if(angles[i]){v[angles[i][0]]+=scale;v[angles[i][1]]-=scale;}
  }
  const flowExpr=[];
  lines.forEach((l,k)=>{
    const a=index.get(l.from),b=index.get(l.to),f=vector(),lv=lossVars[k];
    angleExpr(a,1/l.reactance,f);angleExpr(b,-1/l.reactance,f);flowExpr.push(f);
    le(f,l.capacity);le(neg(f),l.capacity);
    add(balance[a],f,-1);add(balance[b],f,1);
    balance[a][lv]-=.5;balance[b][lv]-=.5;
    const coefficient=l.resistance/BASE_MVA;
    le(unit(lv),coefficient*l.capacity*l.capacity);
    objective[lv]=-1e-6;
    const segments=6;
    for(let j=0;j<segments;j++){
      const lo=l.capacity*j/segments,hi=l.capacity*(j+1)/segments;
      const slope=coefficient*(lo+hi),rhs=coefficient*lo*hi;
      for(const sign of [-1,1]){
        const constraint=Float64Array.from(f,v=>sign*slope*v);constraint[lv]-=1;le(constraint,rhs);
      }
    }
  });
  balance.forEach(v=>eq(v,0));
  const solution=maximize(A,bounds,objective);
  if(solution.status!=='optimal') throw Error('계통 계산을 완료하지 못했습니다. 입력값을 확인하세요.');
  const x=solution.x,nonneg=v=>Math.max(0,Math.abs(v)<1e-7?0:v);
  const dot=v=>v.reduce((s,a,i)=>s+a*x[i],0);
  const nodeResults=nodes.map((n,i)=>({id:n.id,generation:nonneg(x[gen[i]]),served:nonneg(x[served[i]]),
    angle:angles[i]?(x[angles[i][0]]-x[angles[i][1]])/BASE_MVA:0}));
  const lineResults=Object.create(null);
  lines.forEach((l,k)=>{
    const flow=dot(flowExpr[k]),loss=nonneg(x[lossVars[k]]);
    const magnitude=Math.min(l.capacity,Math.abs(flow)), step=l.capacity/6;
    const lo=Math.min(5,Math.floor(magnitude/step))*step,hi=lo+step;
    const interpolatedLoss=l.resistance/BASE_MVA*((lo+hi)*magnitude-lo*hi);
    lineResults[l.id]={flow:Math.abs(flow)<1e-7?0:flow,loss,quadraticLoss:l.resistance/BASE_MVA*flow*flow,
      artificialLoss:Math.max(0,loss-interpolatedLoss),loading:Math.abs(flow)/l.capacity};
  });
  const sum=(items,fn)=>items.reduce((a,v)=>a+fn(v),0);
  const generation=sum(nodeResults,n=>n.generation),delivered=sum(nodeResults,n=>n.served);
  const demand=sum(nodes,n=>n.demand),loss=sum(Object.values(lineResults),l=>l.loss);
  const annualFactor=1000*grid.settings.hours;
  const gross=sum(nodes,(n)=>n.value*nodeResults[index.get(n.id)].served)*annualFactor;
  const generationCost=sum(nodes,n=>n.cost*nodeResults[index.get(n.id)].generation)*annualFactor;
  const capital=sum(grid.lines,l=>l.enabled&&l.planned?l.capital*1e8:0);
  const annualCapital=capital*capitalRecovery(grid.settings.discount,grid.settings.years);
  const maintenance=capital*grid.settings.maintenance/100;
  const operating=gross-generationCost,net=operating-annualCapital-maintenance;
  const excess=sum(Object.values(lineResults),l=>l.artificialLoss);
  return {nodes:nodeResults,lines:lineResults,generation,delivered,demand,unserved:Math.max(0,demand-delivered),
    loss,capital,annualCapital,maintenance,gross,generationCost,operating,net,
    balance:generation-delivered-loss,lossApproximationExcess:excess};
}

export function candidateResults(grid,current=solveGrid(grid)) {
  return grid.lines.filter(l=>l.planned&&!l.enabled).map(l=>{
    const variant=clone(grid);variant.lines.find(x=>x.id===l.id).enabled=true;
    const result=solveGrid(variant);
    return {id:l.id,benefit:result.net-current.net,service:result.delivered-current.delivered,
      operatingGain:result.operating-current.operating,capital:l.capital*1e8};
  }).sort((a,b)=>b.benefit-a.benefit);
}
