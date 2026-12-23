// Historical KPX constraint groups, reproduced in KCCI SGI 2024, table 6.
// Pair orientation is a scenario assumption. It is not a live constraint limit.
export const CONSTRAINT_TARGETS = [
  {label:'수도권',group:0,evidence:'수도권 융통 제약 이력'},
  {label:'충청',group:-1,evidence:'내부 제약 이력 · 수요측 방향 미확인'},
  {label:'부산',group:3,evidence:'부산 유입 제약 이력'},
  {label:'강원',group:-1,evidence:'동해안 유출 제약 이력 · 수요측 근거 미확인'}
];
export const CONSTRAINT_GROUPS = [
  {label:'수도권 융통',pairs:[['신중부','신안성'],['신태백','신가평'],['아산','화성'],['신충주','여주'],['신온양','서서울'],['신진천','신안성']]},
  {label:'인천 유출',pairs:[['신인천','신김포'],['가정','신가좌']]},
  {label:'호남–충청 융통',pairs:[['신옥천','세종'],['청양','신탕정']]},
  {label:'부산 유입',pairs:[['고리','신양산'],['신울산','북부산'],['울산화력','북부산'],['신김해','북부산']]},
  {label:'충청 내부',pairs:[['아산','예산']]},
  {label:'신서천 화력 유출',pairs:[['서천','옥산'],['관창','청양']]},
  {label:'전북 내부',pairs:[['동군산','장항'],['동군산','군산']]}
];
export function makeConstraintScreen(model,sourceIndex=0) {
  const meta=model.constraintScreen;
  if(meta?.basis!=='local-replacement-v1'||!Array.isArray(meta.loadMW)||!Array.isArray(meta.downMW)||
     meta.loadMW.length!==4||meta.downMW.length!==4||
     ![...meta.loadMW,...meta.downMW].every(v=>Number.isFinite(v)&&v>=0)||
     !Number.isInteger(sourceIndex)||sourceIndex<0)return null;
  const mode=meta.sourceModes?.[sourceIndex]??(sourceIndex===0?{label:'호남 전체 비례',headroomMW:model.sourceHeadroom}:null);
  const offset=15+4*sourceIndex;
  if(!mode||!Number.isFinite(mode.headroomMW)||mode.headroomMW<=0||
     model.edges.some(e=>e.length<offset+4||!e.slice(offset,offset+4).every(Number.isFinite)))return null;
  // Replace the legacy sensitivity columns with local generation replacement.
  const edges=model.edges.map(e=>{const c=[...e];for(let j=0;j<4;j++)c[10+j]=e[offset+j];return c;});
  const groups=CONSTRAINT_GROUPS.map(group=>{
    const matches=[],seen=new Set();
    for(const [from,to] of group.pairs)edges.forEach((e,i)=>{
      if(e[2]!==0||seen.has(i))return;
      const a=model.buses[e[0]]?.[0]??'',b=model.buses[e[1]]?.[0]??'';
      const sign=a.includes(from)&&b.includes(to)?1:b.includes(from)&&a.includes(to)?-1:0;
      if(sign){matches.push({i,sign});seen.add(i);}
    });
    return {label:group.label,lines:matches.length,
      coefficients:Array.from({length:4},(_,j)=>matches.reduce((v,m)=>v+m.sign*edges[m.i][10+j],0)),
      baseline:matches.reduce((v,m)=>v+m.sign*edges[m.i][9],0)};
  });
  return {model:{...model,edges,sourceHeadroom:mode.headroomMW},groups,
    sourceLabel:mode.label,loadMW:[...meta.loadMW],downMW:[...meta.downMW]};
}
export function screenScenario(screen,requested,room) {
  if(!screen)return {demands:[0,0,0,0],corridorLimits:[]};
  const demands=CONSTRAINT_TARGETS.map((t,i)=>requested[i]?.active&&t.group>=0&&screen.groups[t.group].lines>0?
    Math.min(screen.loadMW[i],screen.downMW[i],Math.max(0,Number(requested[i].mw)||0)):0);
  const corridorLimits=screen.groups.flatMap((g,i)=>g.lines>0?
    [{coefficients:g.coefficients,maxIncreaseMW:Math.max(0,Number(room[i])||0)}]:[]);
  return {demands,corridorLimits};
}
