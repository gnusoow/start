import {REGIONS,TYPES,FIELDS,PROCESSES,SCENARIOS,defaultState,scenarioState,makeRoute,technology,poster,capitalRate,criticalLines,lineSnapshot} from './gridflex-model.js';
import {GRID} from './grid-data.js';
import {GridMap} from './map-view.js';
import {GUIDES} from './tech-guide.js';

const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(v,d=1)=>Number.isFinite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:d}):'—';
const num=v=>Math.max(0,Number(v)||0);
const unit=(v,u,d=1)=>Number.isFinite(v)?fmt(v,d)+' '+u:'—';
const won=v=>unit(v,'억 원',2);
const opt=(values,selected)=>values.map(v=>'<option value="'+esc(v)+'" '+(v===selected?'selected':'')+'>'+esc(v)+'</option>').join('');
const get=(o,path)=>path.split('.').reduce((v,k)=>v?.[k],o);
function put(o,path,value){const keys=path.split('.'),last=keys.pop();keys.reduce((v,k)=>v[k],o)[last]=value;}
function field(label,path,value,u='',step=1,min=0,max=null,scope='state'){
  return '<label class="field">'+esc(label)+(u?'<span>'+esc(u)+'</span>':'')+
    '<input type="number" data-'+scope+'="'+esc(path)+'" value="'+esc(value)+'" min="'+min+'" step="'+step+'" '+(max==null?'':'max="'+max+'"')+'></label>';
}
function selectField(label,path,value,values,scope='state'){
  const names={business:'사업자 관점',social:'사회적 관점'};
  return '<label class="field">'+esc(label)+'<select data-'+scope+'="'+esc(path)+'">'+values.map(v=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(names[v]||v)+'</option>').join('')+'</select></label>';
}
const row=(a,b)=>'<div class="result-row"><span>'+esc(a)+'</span><b>'+esc(b)+'</b></div>';
const metric=(a,b,u='')=>'<div class="metric"><small>'+esc(a)+'</small><strong>'+esc(b)+' <span class="unit">'+esc(u)+'</span></strong></div>';
let state=defaultState(),post={surplus:100,hours:4,days:200,compute:30,industry:20,newMW:30,value:400,capex:200,opex:25,years:10,discount:6};
let result=null,shown=null,draft=null,editId=null,pick='origin',recommendation=null,undo=null,seq=0,timer=0,playing=false,playTimer=0,compareSeq=0;
let recSeq=0,setupState=null,setupPreset='poster',explaining=null,previewRoute=null,techPending=false,hasStarted=false;
let compareOptions={lineMW:50,lineCost:8,lineOM:.03,lead:5,essMW:30,essMWh:120,essCost:9};
const worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
const map=new GridMap($('map'),{region:chooseRegion,route:id=>{if(state.mode==='precise')explainRoute(id);},tech:explainType,line:showLine,bus:showBus,
  corridor:c=>showDialog('권역 송전 구간',row('구간',state.origin+' → '+state.dest)+row('현재 송전',unit(c.flow,'MW'))+
    row('가용 한도',unit(c.cap,'MW'))+'<p>점선은 권역 간 흐름 안내입니다. 실제 개별 선로는 지도에서 선택해 확인하세요.</p>')});
function status(text){$('status').textContent=text;}
function schedule(){
  recSeq++;recommendation=null;
  renderQuickControls();
  if(state.mode==='poster'){renderPoster();return;}
  clearTimeout(timer);const id=++seq;status('계산 중');
  timer=setTimeout(()=>worker.postMessage({id,kind:'simulate',state:structuredClone(state)}),140);
}
worker.onmessage=({data:m})=>{
  if(m.kind==='evaluate')return;
  if(m.kind==='compare'){if(m.id===compareSeq)renderComparison(m.result,m.error);return;}
  if(m.kind==='recommend'){
    if(m.id!==recSeq)return;
    if(m.error||m.result?.status!=='optimal'){$('recommendation').innerHTML='<p class="warn">'+esc(m.error||m.result?.message||'추천을 계산할 수 없습니다.')+'</p>';return;}
    recommendation=m.result;renderRecommendation();return;
  }
  if(m.id!==seq)return;
  if(m.error||m.result?.status!=='optimal'){
    status('계산 확인');$('result-body').innerHTML='<div class="warn">'+esc(m.error||m.result?.message||'계산할 수 없습니다.')+'</div>';
    return;
  }
  result=m.result;shown=structuredClone(state);status('계산 완료');renderAllResults();
  updateMapSummary();
  if($('tech-dialog').open){techPending=false;fillTechEffect();}
};
worker.onerror=()=>{status('계산 오류');$('result-body').innerHTML='<div class="warn">계산 모듈을 불러오지 못했습니다. 페이지를 새로고침해 주세요.</div>';};
function renderControls(){
  $('scenario').innerHTML=SCENARIOS.map(([id,name])=>'<option value="'+id+'" '+(id===state.preset?'selected':'')+'>'+esc(name)+'</option>').join('');
  $('grid-controls').innerHTML=selectField('주요 출발 권역','origin',state.origin,REGIONS)+selectField('주요 수요 권역','dest',state.dest,REGIONS)+
    field('기존 구간 가용 용량','corridor',state.corridor,'MW',1)+field('선로 여유 사용률','availability',state.availability,'%',1,0,100)+
    field('기준 조류 반영률','baseScale',state.baseScale,'%',1,0,100)+field('송전 손실률','loss',state.loss,'%',.1,0,99);
  $('region-controls').innerHTML=REGIONS.map(r=>'<div class="region-box"><strong>'+r+'</strong>'+
    [['renew','재생 발전','MW'],['firm','기타 발전','MW'],['local','지역 내 수요','MW'],['existing','이전 대상 포함 기존 부하','MW'],['new','조건부 신규 수요','MW']].map(([k,l,u])=>field(l,'regions.'+r+'.'+k,state.regions[r][k],u)).join('')+'</div>').join('')+
    '<p class="hint">지역 내 수요는 지역 발전에서 먼저 차감합니다. 지역 발전 부족은 지도 정보에 표시되며, 수입 실험은 기존 부하와 신규 수요 항목으로 설정합니다. 신규 수요는 주요 수요 권역에 배분합니다.</p>'+
    [['compute','연산 대상 비율'],['industry','산업 대상 비율'],['thermal','냉각·가열 대상 비율']].map(([k,l])=>field(l,'shares.'+k,state.shares[k],'%',1,0,100)).join('');
  $('money-controls').innerHTML=[
    ['잉여 시작 시각','start','시',1,0,23],['잉여 발생 지속','duration','h/일',1,0,24],['신규 수요 시작','peakStart','시',1,0,23],['신규 수요 지속','peakHours','h/일',1,0,24],
    ['연간 발생일','days','일',1,0,365],['출발 전력 조달비','price','원/kWh',1,0,null],['기존 현지 발전비','localCost','원/kWh',1,0,null],
    ['데이터센터 기회가치','value','원/kWh',1,0,null],['산업시설 기회가치','industryValue','원/kWh',1,0,null],
    ['신규 수요 중 데이터센터','dcShare','%',1,0,100],['출력제어 감소 외부편익','curtailValue','원/kWh',1,0,null],
    ['총 투자 예산','budget','억 원',1,0,null],['할인율','discount','%',.1,0,100],['분석 기간','years','년',1,1,50]
  ].map(([l,k,u,st,min,max])=>field(l,k,state[k],u,st,min,max)).join('')+
    selectField('사업 관점','perspective',state.perspective,['business','social'])+
    '<label class="field"><input type="checkbox" data-state="gpuValueOn" '+(Number(state.gpuValueOn)?'checked':'')+'> GPU 기여이익으로 신규 가치 계산</label>'+
    [['gpuRevenue','GPU 시간당 매출','원/GPU·h',1],['gpuNonPower','GPU 시간당 비전력비','원/GPU·h',1],['gpuKw','GPU 소비전력','kW',.01],['gpuUtil','GPU 가동률','%',1],['newPUE','신규 시설 PUE','배',.01]].map(([k,l,u,st])=>field(l,k,state[k],u,st)).join('')+
    '<p class="hint">business는 사업자 비용, social은 사회적 관점으로 기업 보상금을 이전지출로 제외합니다.</p>';
  $('objective').value=state.objective;$('target').value=state.target;
  renderRoutes();
}
function renderRoutes(){
  $('route-count').textContent=state.routes.length;
  $('route-list').innerHTML=state.routes.length?state.routes.map(r=>{const t=TYPES.find(t=>t.id===r.type);
    return '<div class="route-item"><span class="swatch" style="background:'+t.color+'"></span><button class="subtle" data-edit="'+esc(r.id)+'" style="padding:0;border:0;text-align:left;flex:1"><b>'+esc(t.name)+'</b><small>'+esc(r.origin)+' → '+esc(r.dest)+' · '+fmt(r.cap)+' MW</small></button><input class="toggle" type="checkbox" data-enable="'+esc(r.id)+'" '+(r.enabled!==false?'checked':'')+' aria-label="경로 활성화"></div>';
  }).join(''):'<p class="empty">아직 구축한 경로가 없습니다. 먼저 기존 병목을 살펴보세요.</p>';
  $('route-legend').innerHTML=state.routes.filter(r=>r.enabled!==false).map(r=>{const t=TYPES.find(t=>t.id===r.type);return '<span><i class="dot" style="background:'+t.color+'"></i>'+esc(t.name)+'</span>';}).join('');
}
function mode(mode){
  state.mode=mode;closeEditor();$('line-info').hidden=true;stop();
  $('precise-mode').classList.toggle('selected',mode==='precise');$('poster-mode').classList.toggle('selected',mode==='poster');
  $('precise-controls').hidden=mode!=='precise';$('poster-controls').hidden=mode!=='poster';
  $('optimizer').hidden=mode==='poster';$('compare').hidden=mode==='poster';
  renderQuickControls();
  if(mode==='poster'){seq++;renderPosterFields();renderPoster();}else{renderControls();schedule();}
}
const posterFields=[['잉여전력','surplus','MW'],['일일 발생시간','hours','h'],['연간 발생일','days','일'],['디지털 연산','compute','MW'],['산업 중간재','industry','MW'],['신규 가동 용량','newMW','MW'],['경제적 기회가치','value','원/kWh'],['초기 투자비','capex','억 원'],['연간 운영비','opex','억 원'],['분석 기간','years','년'],['할인율','discount','%']];
function renderPosterFields(){$('poster-fields').innerHTML=posterFields.map(([l,k,u])=>field(l,k,post[k],u,k==='discount'?.1:1,0,k==='hours'?24:k==='days'?365:k==='years'?50:null,'post')).join('');}
function renderPoster(){
  const p=poster(post),routes=[makeRoute('compute','호남','수도권',post.compute),makeRoute('industry','호남','수도권',post.industry)];
  routes[0].id='poster-compute';routes[1].id='poster-industry';
  const hours=Array.from({length:24},(_,h)=>{
    const active=h>=11&&h<11+Math.min(24,Math.floor(post.hours)),surplus=active?post.surplus:0;
    const used=active&&post.hours>0?p.used*1000/(post.hours*post.days||Infinity):0;
    const newMW=active?p.newMW:0,share=(post.compute+post.industry)>0?post.compute/(post.compute+post.industry):0;
    const baseP=Math.min(used,Math.max(0,surplus-newMW)),physical=Math.max(0,baseP+newMW-used);
    const regions=Object.fromEntries(REGIONS.map(r=>[r,{surplus:r==='호남'?surplus:0,new:r==='수도권'?newMW:0}]));
    return {h,regions,base:{p:baseP,served:baseP,newServed:0},flows:physical?[{a:'호남',b:'수도권',mw:physical}]:[],
      inputs:[used*share,used*(1-share)],outputs:[used*share,used*(1-share)],newMW,curtailed:Math.max(0,surplus-physical-used),shifted:used,loss:0,relief:baseP-physical};
  });
  shown={...state,origin:'호남',dest:'수도권',routes,baseScale:50,availability:85};
  result={hours,routes};renderTime();renderChart();renderMap();
  $('result-body').innerHTML='<div class="hero-metric"><small>10년 기준 순현재가치 · 현재 입력 기간</small><strong class="'+(p.npv<0?'negative':'')+'">'+won(p.npv)+'</strong></div>'+
    '<div class="metric-grid">'+metric('연간 잉여전력',fmt(p.available),'GWh')+metric('가상망 활용',fmt(p.used),'GWh')+
    metric('신규 가동 전력',fmt(p.newGWh),'GWh')+metric('연간 순편익',fmt(p.net),'억 원')+'</div>'+
    '<div class="result-section"><h3>포스터 경제성</h3>'+row('연간 기회가치',won(p.value))+row('초기 투자비',won(p.capex))+row('연간 운영비',won(p.opex))+
    row('단순 회수기간',unit(p.payback,'년',2))+row('BCR',fmt(p.bcr,2))+row('ROI · 비할인',unit(p.roi,'%',1))+'</div>'+
    '<p class="hint">시간 지연과 손실을 생략한 예시입니다. 지도 흐름은 단순화된 설명용입니다.</p>';
  status('포스터 계산');
}
function renderMap(){if(shown&&result)map.set(shown,result,num(state.viewHour));updateMapSummary();}
function renderTime(){
  $('hour').value=state.viewHour;$('time-label').textContent=String(state.viewHour).padStart(2,'0')+':00';
}
function renderChart(){
  if(!result?.hours)return;
  const a=result.hours,vals=a.map(h=>[h.regions[shown.origin]?.surplus||0,h.curtailed||0,h.newMW||0]);
  const max=Math.max(1,...vals.flat()),w=480,base=96,plot=78;
  let svg='<svg viewBox="0 0 480 116" preserveAspectRatio="none" role="img" aria-label="시간별 전력량">';
  for(let j=0;j<=3;j++)svg+='<path d="M0 '+(base-j*plot/3)+' H480" stroke="#2b4053" stroke-width="1"/>';
  vals.forEach(([sur,cur,n],h)=>{const x=h*20+3,bar=(v)=>v/max*plot;
    svg+='<g data-hour="'+h+'" style="cursor:pointer"><rect x="'+x+'" y="'+(base-bar(sur))+'" width="14" height="'+bar(sur)+'" rx="2" fill="#526778"/>'+
      '<rect x="'+(x+2)+'" y="'+(base-bar(cur))+'" width="10" height="'+bar(cur)+'" rx="2" fill="#42d39a"/>'+
      '<rect x="'+(x+5)+'" y="'+(base-bar(n))+'" width="5" height="'+bar(n)+'" fill="#56a8ff"/>'+
      (h===state.viewHour?'<rect x="'+h*20+'" y="8" width="20" height="90" fill="#82ddd7" opacity=".12"/>':'')+'</g>';
    if(h%4===0)svg+='<text x="'+x+'" y="112" fill="#92a7bc" font-size="10">'+String(h).padStart(2,'0')+'</text>';
  });$('chart').innerHTML=svg+'</svg>';
}
function renderAllResults(){
  renderTime();renderMap();renderChart();
  if(state.mode!=='precise'||!result)return;
  const r=result,h=r.hours[state.viewHour],origin=h.regions[state.origin],dest=h.regions[state.dest],neg=r.npv<0?'negative':'';
  const f=h.flows.find(v=>v.a===state.origin&&v.b===state.dest)?.mw||0;
  const lines=criticalLines(h.flows,state);
  $('result-body').innerHTML='<div class="hero-metric"><small>'+state.years+'년 순현재가치</small><strong class="'+neg+'">'+won(r.npv)+'</strong></div>'+
    '<div class="metric-grid">'+metric('현재 출발지 잉여',fmt(origin.surplus),'MW')+metric('잔여 출력제어',fmt(h.curtailed),'MW')+
    metric('기존 부하 대체',fmt(h.shifted),'MW')+metric('신규 공급',fmt(h.newMW),'MW')+
    metric('기존 구간 조류 감소',fmt(h.relief),'MW')+metric('송전 손실',fmt(h.loss),'MW')+'</div>'+
    '<p class="hint">현재 '+String(state.viewHour).padStart(2,'0')+'시 · 기존 구간 '+fmt(f)+' MW / '+fmt(r.cap)+' MW. 신규 수요 '+fmt(dest.new)+' MW</p>'+
    '<details class="result-section"><summary>주요 선로 부하율</summary>'+lines.map(v=>'<button class="subtle full" data-inspect="'+v.i+'" style="text-align:left;margin-top:5px">'+
      esc(v.name)+' · '+fmt(v.load*100)+'%</button>').join('')+'<p class="hint">선택 구간 민감도가 있는 선로 중 정격 대비 부하율 순서입니다.</p></details>'+
    '<div class="result-section"><h3>연간 에너지</h3>'+row('잉여 활용',unit(r.annualInput/1000,'GWh'))+row('남은 출력제어',unit(r.annualWaste/1000,'GWh'))+
    row('기존 부하 대체',unit(r.annualShift/1000,'GWh'))+row('추가 신규 공급',unit(r.annualNew/1000,'GWh'))+row('선로 손실',unit(r.annualLoss/1000,'GWh'))+'</div>'+
    '<div class="result-section"><h3>경제성</h3>'+row('초기 투자비',won(r.capex))+row('연간 고정 운영비',won(r.om))+row('연간 순운영비¹',won(r.operating))+
    row('교체·잔존가치 순현재비용',won(r.lifecycleAdjustment))+row('연간 총편익',won(r.value))+row('연간 순편익',won(r.net))+row('ROI · 비할인',unit(r.roi,'%',1))+row('BCR',fmt(r.bcr,2))+
    row('단순 회수기간',unit(r.payback,'년',2))+row('신규 1MW 확보비',won(r.costPerMW))+row('대체 1MWh 환산비',unit(r.costPerMWh,'원',0))+
    '<p class="hint">¹ 기준 대비 조달·운영비 변화와 고정 운영비의 합입니다.</p></div>'+
    '<details class="result-section"><summary>기술별 비용과 효과</summary>'+r.routes.map((v,i)=>{const t=TYPES.find(t=>t.id===v.type),q=r.routeStats[i];return '<div class="region-box"><strong style="color:'+t.color+'">'+esc(t.name)+'</strong>'+
      row('기존 / 신규 용량',fmt(v.idleBuilt)+' / '+fmt(v.newBuilt)+' MW')+row('초기 투자',won(v.cost))+row('연간 고정비',won(v.cap*v.om))+
      row('연간 입력',unit(q.input/1000,'GWh'))+row('대체·방전 출력',unit(q.delivered/1000,'GWh'))+row('연간 변동비',won(q.cost))+'</div>';}).join('')+
    '<p class="hint">공유 계통의 신규 편익은 기술별 합산이 불가능해 전체 경제성에 한 번만 반영합니다.</p>'+
    '<button id="evaluate" class="full">기술별 단독 손익·손익분기 계산</button><div id="evaluation-output"></div></details>'+
    '<details class="result-section"><summary>사업화 손익분기</summary>'+row('최대 허용 투자비',won(r.breakEven.maxCapex))+row('최대 연간 고정 운영비',won(r.breakEven.maxOpex))+
    row('최소 연간 발생시간¹',unit(r.breakEven.minHours,'h',0))+'<p class="hint">¹ 현재 시간당 순기여가 일정하다는 선형 근사입니다. 제약이 바뀌면 다시 계산해야 합니다.</p></details>'+
    (r.warnings.length?r.warnings.map(w=>'<div class="warn">'+esc(w)+'</div>').join(''):'');
}
function chooseRegion(r){
  if(draft){draft[pick]=r;if(draft.origin===draft.dest)draft[pick==='origin'?'dest':'origin']=REGIONS.find(v=>v!==r);pick=pick==='origin'?'dest':'origin';renderEditor();return;}
  const d=result?.hours?.[state.viewHour]?.regions?.[r];
  showDialog(r+' 권역',d?row('발전',unit(d.gen,'MW'))+row('지역 내 수요',unit(d.local,'MW'))+row('지역 발전 부족',unit(d.localShortfall,'MW'))+row('잉여',unit(d.surplus,'MW'))+row('기존 대상 부하',unit(d.existing,'MW'))+row('신규 수요',unit(d.new,'MW')):'<p>계산 중입니다.</p>');
}
function openEditor(id=null,initial=null){
  if(state.mode!=='precise')return;
  mobilePanel('map');
  const existing=state.routes.find(r=>r.id===id);editId=existing?.id||null;
  draft=existing?structuredClone(existing):initial?structuredClone(initial):makeRoute('compute',state.origin,state.dest,30);pick='origin';
  closeLineInfo();$('editor').hidden=false;renderEditor();if(!$('editor').open)$('editor').showModal();
}
function closeEditor(){draft=null;editId=null;if($('editor').open)$('editor').close();$('editor').hidden=true;}
function renderEditor(){
  if(!draft)return;
  $('editor-title').textContent=editId?'가상 송전망 수정':'가상 송전망 구축';
  const t=TYPES.find(t=>t.id===draft.type);
  $('editor-body').innerHTML='<label class="field">1 · 기술 선택<select data-draft="type">'+TYPES.map(v=>'<option value="'+v.id+'" '+(v.id===draft.type?'selected':'')+'>'+esc(v.name)+'</option>').join('')+'</select></label>'+
    '<p class="hint">'+esc(t.description)+'</p>'+selectField('2 · 출발 권역','origin',draft.origin,REGIONS,'draft')+
    selectField('3 · 목적 권역','dest',draft.dest,REGIONS,'draft')+
    field('4 · 구축 용량','cap',draft.cap,'MW',.1,0,null,'draft')+
    field('최적화 구축 상한','maxCap',draft.maxCap??100,'MW',.1,0,null,'draft')+
    '<details open><summary>5 · 기존 자원·투자</summary>'+
    [['idle','기존 유휴 용량','MW',1],['idleUse','기존 자원 활용률','%',1],['idleCost','기존 자원 개조비','억원/MW',.1],['om','연간 고정 운영비','억원/MW',.01]].map(([k,l,u,st])=>field(l,k,draft[k],u,st,0,k==='idleUse'?100:null,'draft')).join('')+'</details>'+
    '<details open><summary>6 · 기술별 조건</summary>'+(draft.type==='industry'?'<label class="field">대상 산업공정<select data-process>'+PROCESSES.map(p=>'<option value="'+p.id+'" '+((draft.process||'custom')===p.id?'selected':'')+'>'+p.name+'</option>').join('')+'</select></label>':'')+
    FIELDS[draft.type].map(([k,l,u,v])=>k==='transport'?selectField(l,k,String(draft[k]),['0','1'],'draft'):
      field(l,k,draft[k]??v,u,typeof v==='number'&&v<10?.01:1,0,u==='%'?100:null,'draft')).join('')+'</details>';
  $('delete-route').hidden=!editId;previewDraft();
}
function previewDraft(){
  if(!draft)return;const tech=technology(draft),idle=Math.min(num(draft.cap),num(draft.idle)*num(draft.idleUse)/100);
  const cost=idle*capitalRate(draft,true)+(num(draft.cap)-idle)*capitalRate(draft);
  $('editor-preview').innerHTML='<b>7 · 적용 전 확인</b><br>기존 활용 '+fmt(idle)+' MW · 신규 '+fmt(num(draft.cap)-idle)+' MW<br>투자비 '+won(cost)+' · 최대 환산계수 '+fmt(tech.factor,2)+'<br>지연 '+tech.delay+'h'+
    (draft.origin===draft.dest?'<br>출발과 목적 권역을 다르게 선택하세요.':'')+
    (Number.isFinite(tech.max)&&draft.cap>tech.max?'<br>물리 상한 '+unit(tech.max,'MW')+' 초과':'');
  $('save-route').disabled=draft.origin===draft.dest||!num(draft.cap);
}
function saveRoute(){
  if(!draft||draft.origin===draft.dest||!num(draft.cap))return;
  if(editId)state.routes=state.routes.map(r=>r.id===editId?draft:r);else state.routes.push(draft);
  closeEditor();renderRoutes();recommendation=null;$('recommendation').innerHTML='';schedule();
}
function showLine(i,l){
  mobilePanel('map');
  closeEditor();const e=GRID.edges[i];$('line-info').hidden=false;
  const info=lineSnapshot(i,result?.hours?.[state.viewHour]?.flows||[],state);
  $('line-body').innerHTML='<h3>'+esc(e[3])+'</h3>'+row('모선',GRID.buses[e[0]][0]+' ↔ '+GRID.buses[e[1]][0])+
    row('정격',unit(info.rating,'MW'))+row('현재 모델 조류',unit(info.flow,'MW'))+row('정격 대비 부하율',unit(info.load*100,'%',1))+
    '<label class="field">이 선로 여유 사용률 <span>%</span><input type="number" min="0" max="100" data-line="'+i+'" value="'+esc(state.lineOverrides[i]??state.availability)+'"></label>'+
    '<p class="hint">기준 조류는 과거 모델에서 가져온 추정치에 반영률을 적용한 값입니다.</p>';
  if(!$('line-info').open)$('line-info').showModal();
}
function showBus(i,plant){
  const b=GRID.buses[i],connected=GRID.edges.filter(e=>e[0]===i||e[1]===i);
  const head=connected.reduce((a,e)=>a+Math.max(0,e[7]-Math.abs(e[8])*state.baseScale/100),0);
  showDialog(plant?'발전 모선':'모선 정보',row('이름',b[0])+row('권역',b[1])+row('전압',unit(b[2],'kV'))+
    row('연결 설비',unit(connected.length,'개',0))+row('연결 설비 여유 합계',unit(head,'MW'))+
    '<p>연결 설비 여유의 합계는 변전소의 실제 공급 가능 용량을 뜻하지 않습니다.</p>');
}
function showDialog(title,body){$('dialog-title').textContent=title;$('dialog-body').innerHTML=body;if(!$('info-dialog').open)$('info-dialog').showModal();}
function renderRecommendation(){
  const r=recommendation;if(!r)return;
  $('recommendation').innerHTML='<div class="recommend"><b>추천 결과</b>'+
    r.routes.map(v=>row(TYPES.find(t=>t.id===v.type).name,unit(v.cap,'MW'))).join('')+
    row('예상 NPV',won(r.npv))+row('수동 대비 NPV',won(r.npv-(result?.npv||0)))+
    '<p>적용하면 현재 경로를 추천 조합으로 교체합니다.</p><button class="primary full" id="apply-rec">지도에 적용</button></div>';
}
function requestCompare(){const id=++compareSeq;$('compare-output').innerHTML='<p>비교 계산 중입니다.</p>';
  worker.postMessage({id,kind:'compare',state:structuredClone(state),options:compareOptions});}
function openCompare(){
  const labels=[['lineMW','증설 용량','MW'],['lineCost','증설 단가','억원/MW'],['lineOM','증설 연간 운영비','억원/MW·년'],['lead','증설 소요기간','년'],
    ['essMW','ESS 출력','MW'],['essMWh','ESS 저장량','MWh'],['essCost','ESS 투자 단가','억원/MW']];
  showDialog('방식별 비교','<p>동일한 수요와 기간에서 비교합니다. 증설은 준공 후 편익이 발생하고 투자비는 첫해에 지출한다고 가정합니다.</p>'+
    labels.map(([k,l,u])=>field(l,k,compareOptions[k],u,.1,0,null,'compare')).join('')+
    '<button id="run-compare" class="primary">다시 계산</button><div id="compare-output"></div>');requestCompare();
}
function renderComparison(rows,error){
  if(!$('compare-output'))return;
  $('compare-output').innerHTML=error?'<p class="warn">'+esc(error)+'</p>':'<table><thead><tr><th>방식</th><th>투자비</th><th>연 순편익</th><th>NPV</th><th>신규</th></tr></thead><tbody>'+
    rows.map(r=>'<tr><td>'+esc(r.name)+'</td>'+(r.error?'<td colspan="4">'+esc(r.error)+'</td>':
      '<td>'+won(r.capex)+'</td><td>'+won(r.net)+'</td><td>'+won(r.npv)+'</td><td>'+unit(r.newGWh,'GWh')+(r.lead?'<br>준공 '+unit(r.lead,'년'):'')+'</td>')+'</tr>').join('')+
    '</tbody></table><p class="hint">증설은 권역 한도와 현재 가장 제한적인 선로 한 곳의 정격을 함께 늘립니다. ESS는 출발지에서 충전한 뒤 기존 계통을 통해 공급합니다. 준공 전에는 가상망 편익만 반영합니다.</p>';
}
function method(){
  showDialog('계산식과 자료 출처',`
    <h3>자료의 구분</h3>
    <table><tr><th>구분</th><th>내용</th></tr>
      <tr><td>기존 자료</td><td>이전 공개 모델의 국내 모선 좌표·명칭·전압, 선로 연결·정격·임피던스. 입력 CSV에서 파생한 자료입니다. 지도 연결선은 실제 철탑 경로와 다릅니다.</td></tr>
      <tr><td>모델 추정</td><td>이전 모델의 기준 조류와 권역별 민감도, 사용자가 정한 기준 조류 반영률 및 선로 여유. 실시간 계측값이 아닙니다.</td></tr>
      <tr><td>가상 입력</td><td>지역 발전·수요, 운영 시간, 손실률, 기술별 자원·가격·효율, 경제적 기회가치와 예산. 포스터 값은 제안서의 가정입니다.</td></tr>
    </table>
    <h3>계통과 시간</h3>
    <p>각 시간의 출발 잉여 = max(0, 발전 − 지역 내 수요)입니다. 선택한 시간 밖에는 재생 발전이 지역 수요를 넘지 않는다고 가정합니다. 하루 24개 시간의 결과에 연간 발생일을 곱합니다.</p>
    <p>선로 조류 = 기준 조류 × 반영률 + Σ(권역 민감도 × 권역 송전 MW)입니다. 민감도는 기존 모델의 호남 주입·각 권역 인출 결과의 차이를 이용합니다. 선로 여유는 |기준 조류| + max(0, 정격 − |기준 조류|) × 여유 사용률입니다. 정격 MVA를 역률 1의 MW 한도로 근사합니다. 전압·무효전력·고장 시 안전성은 검증하지 않습니다.</p>
    <p>지역별 공급수지에서 기존에 공급되던 수요를 보전하고, 전력 이동·현지 발전·가상 대체·신규 수요를 맞춥니다. 출발지 입력과 실제 송전량의 합은 해당 시간의 잉여를 넘지 않습니다. 기존 대상 부하는 연산·산업·냉각별 한도를 공유합니다. 기본 손실은 구간별 일정 비율입니다.</p>
    <h3>기술별 계산</h3>
    <table><tr><th>기술</th><th>작동 원리</th></tr>
      <tr><td>디지털 연산</td><td>대체 MW = 입력 MW × 목적 PUE / 출발 PUE × 이전 비율 × 재사용 확률 × GPU 가동률. 사전 연산분은 설정 시간 후 반영하며 실시간 연산은 통신 지연이 기한 이내여야 합니다.</td></tr>
      <tr><td>산업 중간재</td><td>생산량 = 입력 MWh / 출발 원단위. 대체 MW = 생산량 × 목적 원단위 × 공정 분리율 × 품질 유지율. 생산·운송 시간 후 반영합니다.</td></tr>
      <tr><td>물류 에너지</td><td>차량당 배터리에서 예비 SOC와 거리 × 주행 원단위를 제외하고 충방전 효율을 적용합니다. 처리 용량은 차량 수 × 배터리 / 왕복 시간으로 제한합니다.</td></tr>
      <tr><td>열·냉열</td><td>열 MWh = 전기 MWh × 출발 COP. 대체 전력 = 열에너지 × (1 − 시간당 손실률)^시간 / 목적 COP − 보조 소비. 물질 용량은 질량 × (비열 × 온도 차 + 잠열)로 환산합니다.</td></tr>
      <tr><td>지역 부하 교환</td><td>이전 MW = 입력 × 이전 가능 비율 × 신뢰도 × 승인 비율. 사업자 관점은 보상금을 비용으로 포함하고 사회적 관점은 이전지출로 제외합니다.</td></tr>
      <tr><td>유휴 배터리</td><td>SOC(t) = SOC(t−1) + 충전 × 충전효율 − 방전 / 방전효율. SOH와 SOC 범위, 출력 한도를 적용합니다. 계통 방식은 출발지로 방전한 뒤 선로 한도를 거쳐야 합니다. 운송 방식은 도착 지연과 운송 효율을 적용합니다. 사용 기간마다 동일 설비를 교체하고 분석 종료 시 잔존가치를 반영합니다.</td></tr>
    </table>
    <h3>경제성</h3>
    <p>신규 편익 = 기준 대비 신규 공급 MWh × 원/kWh × 1,000. GPU 방식은 (시간당 매출 − 비전력비) × 가동률 / (GPU kW × 신규 PUE)로 원/kWh를 계산합니다. 신규 공급은 물리 수지에 반영된 양만 인정합니다.</p>
    <p>연간 순편익 = 신규 편익 + 선택한 출력제어 외부편익 − 기준 대비 조달·운영비 증가 − 고정 운영비. NPV = −초기 투자비 − 교체비 현재가치 + 잔존가치 현재가치 + 연간 순편익 × [1 − (1 + 할인율)<sup>−기간</sup>] / 할인율입니다. 할인율 0이면 기간을 곱합니다.</p>
    <p>ROI는 비할인 누적 순편익에서 투자비를 뺀 값을 투자비로 나눕니다. BCR은 할인 편익 / (투자비 + 할인 순운영비)입니다. 회수기간은 투자비 / 연간 순편익입니다. 순운영비가 음수이면 BCR은 해석에 주의하세요.</p>
    <p>손익분기 투자비는 연간 순편익의 현재가치입니다. 필요 유휴 용량은 신규·기존 단가 차이로 역산합니다. 최소 발생시간은 시간당 기여이익이 유지된다는 선형 근사입니다. 개별 기술 평가에서 수치를 확인할 수 있습니다.</p>
    <h3>최적화와 한계</h3>
    <p>선형계획으로 시간별 입력·방전·송전·신규 공급과 기존/신규 구축 용량을 결정합니다. 예산, 기술 상한, 수요, 공유 부하, 저장 상태와 선로 한도를 적용합니다. 혼잡 목표는 선택 구간에 가장 민감한 16개 선로의 80% 초과를 최소화합니다.</p>
    <p>시나리오의 반복 일자는 동일한 대표일로 가정합니다. 연도별 가격 변화, 실제 계약·인허가, 설비 교체, 세금, AC 조류 및 N−1 검증은 별도 연구가 필요합니다. 기본 단가 대부분은 실증 견적이 아닌 편집 가능한 실험 가정입니다.</p>
    <h3>참고 자료</h3>
    <p><a href="https://psl.gist.ac.kr/psl/sub01_100933.do" target="_blank" rel="noopener">GIST 전력망 지도</a> · <a href="https://psl.gist.ac.kr/prog/bbsArticle/BBSMSTR_000000012527/list.do" target="_blank" rel="noopener">GIST 시험계통 자료</a> · <a href="https://arxiv.org/abs/2606.12791" target="_blank" rel="noopener">Korea 시험계통 논문</a></p>
    <p><a href="https://epsis.kpx.or.kr/epsisnew/selectEkccIntro.do?menuId=090101" target="_blank" rel="noopener">전력거래소 EPSIS</a> · <a href="https://new.kpx.or.kr/boardDownload.es?bid=0089&list_no=77105&seq=3" target="_blank" rel="noopener">2025 전력시장 통계</a> · <a href="https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-admin-0-countries/" target="_blank" rel="noopener">Natural Earth 지도</a></p>
    <p><a href="https://www.energy.gov/sites/default/files/2024-07/best-practice-guide-data-center-design.pdf" target="_blank" rel="noopener">미국 에너지부 데이터센터 PUE 지침</a> · <a href="https://www.iea.org/files/431d7d22-039e-46d3-9832-090a8b4075fc/EnergyandAIinEastAsia.pdf" target="_blank" rel="noopener">IEA 동아시아 데이터센터 PUE</a></p>
    <p><a href="https://www.energy.gov/cmei/2022-grid-energy-storage-technology-cost-and-performance-assessment" target="_blank" rel="noopener">미국 에너지부 저장 비용·성능 평가</a> · <a href="https://www.nrel.gov/docs/fy23osti/85332.pdf" target="_blank" rel="noopener">NREL 배터리 비용 전망</a> · <a href="https://www.energy.gov/cmei/buildings/articles/dual-purpose-heating-cooling-thermal-battery-flexible-and-energy-efficient" target="_blank" rel="noopener">미국 에너지부 열 저장</a></p>
    <p>GPU 신규비 추정 약 305억 원/MW = 300,107달러 × 가정 환율 1,400원 × 1,000 / (10.2kW × PUE 1.35) / 1억입니다. 서버 가격은 <a href="https://signal65.com/wp-content/uploads/2025/02/Reshaping-AI-Accelerator-Economic-Landscape_Signal65-Insights.pdf" target="_blank" rel="noopener">Signal65의 2025년 견적 사례</a>, 서버 전력은 <a href="https://epoch.ai/latest/nvidia-rubin-ai-compute-buildout" target="_blank" rel="noopener">Epoch의 H100 전력 사례</a>를 이용했습니다. 건물·네트워크 증설비는 제외했습니다.</p>
    <p>산업 원단위 예시의 전기로는 <a href="https://www.iea.org/files/135d18c1-7640-4918-ad53-c093130f2513/Energy_Efficiency_Indicators_Essentials_for_Policy_Making.pdf#page=89" target="_blank" rel="noopener">IEA 1.6GJ/톤</a>을 3.6으로 나눴습니다. 시멘트는 <a href="https://www.iea.org/articles/driving-energy-efficiency-in-heavy-industries" target="_blank" rel="noopener">IEA 산업 자료</a>의 100kWh/톤, 알루미늄은 <a href="https://www.energy.gov/sites/prod/files/2013/11/f4/aluminum.pdf#page=15" target="_blank" rel="noopener">미국 에너지부의 과거 15.18kWh/kg 사례</a>를 사용했습니다. 공장별 실측값과 다를 수 있습니다.</p>
    <p>위 자료는 계산 구조와 비용 범위를 검토하는 참고 자료입니다. 국내 개별 프로젝트의 단가로 직접 적용하지 않았습니다. 전력 가격과 가치 입력은 실제 계약에 맞게 변경하세요.</p>
  `); 
}
function help(){
  showDialog('처음 사용하는 방법',`
    <h3>1 · 조건 선택</h3><p>처음 뜨는 창에서 시나리오를 고르세요. 핵심 수치도 선택적으로 바꿀 수 있습니다. 처음으로 버튼으로 새 실험을 시작합니다.</p>
    <h3>2 · 지도에서 적용</h3><p>지도 아래의 기술을 누르면 기본 용량으로 즉시 적용되고 작동 원리가 열립니다. 적용 경로를 다시 눌러 용량을 수정하거나 취소할 수 있습니다.</p>
    <h3>3 · 추천과 결과</h3><p>상단 AI 추천에서 현재 조건의 최적 조합을 계산하고 지도에 적용하세요. 지도 위 수치와 아래 결과 보기에서 공급량과 손익을 확인합니다.</p>
    <h3>4 · 세부 실험</h3><p>상세 조절에서 지역별 수요, 비용과 시간을 바꾸거나 포스터 재현 모드를 선택하세요. 지도 아래 시간 막대로 시간별 흐름을 확인할 수 있습니다.</p>
    <p>자료의 근거와 계산식은 상단 계산·자료에서 확인하세요.</p>
    <h3>공개 사이트 접속</h3><img src="./grid-flow-lab-qr.svg" alt="공개 사이트 접속 QR 코드" width="150" height="150">
    <p><a href="https://grid-flow-lab.xoxo0511.chatgpt.site" target="_blank" rel="noopener">Grid Flow Lab 공개 사이트</a></p>
  `);
}
let evaluationSeq=0;
worker.addEventListener('message',({data:m})=>{
  if(m.kind!=='evaluate'||m.id!==evaluationSeq)return;
  const target=$('evaluation-output');if(!target)return;
  target.innerHTML=m.error?'<p class="warn">'+esc(m.error)+'</p>':m.result.length?m.result.map(v=>{
    const r=state.routes.find(q=>q.id===v.id),t=TYPES.find(t=>t.id===r?.type);
    return '<div class="region-box"><strong>'+esc(t?.name||'기술')+'</strong>'+(v.error?'<p>'+esc(v.error)+'</p>':
      row('단독 NPV',won(v.npv))+row('최대 투자비',won(v.maxCapex))+row('최대 연간 운영비',won(v.maxOpex))+
      row('최소 발생시간',unit(v.minHours,'h/년',0))+row('필요 유휴 용량',unit(v.minIdle,'MW'))+
      (v.requiredIdleFeasible===false?'<p class="hint">현재 유휴 자원 범위에서는 투자비 조건을 충족하지 못합니다.</p>':''))+'</div>';
  }).join(''):'<p class="hint">먼저 가상망을 추가하세요.</p>';
});
function updateState(el){
  if(el.dataset.state!==undefined){
    const k=el.dataset.state;let v=el.type==='checkbox'?Number(el.checked):el.type==='number'?Number(el.value):el.value;
    if(typeof v==='number'){v=Math.max(Number(el.min||0),Math.min(el.max!==''?Number(el.max):Infinity,Number.isFinite(v)?v:0));}
    put(state,k,v);
    if((k==='origin'||k==='dest')&&state.origin===state.dest){const other=k==='origin'?'dest':'origin';state[other]=REGIONS.find(r=>r!==v);renderControls();}
    recommendation=null;$('recommendation').innerHTML='';schedule();
  }else if(el.dataset.post!==undefined){
    const k=el.dataset.post;post[k]=Math.max(Number(el.min||0),Math.min(el.max!==''?Number(el.max):Infinity,Number(el.value)||0));renderPoster();
  }else if(el.dataset.draft!==undefined&&draft){
    const k=el.dataset.draft,v=el.type==='number'?Math.max(Number(el.min||0),Math.min(el.max!==''?Number(el.max):Infinity,Number(el.value)||0)):el.value;
    if(k==='type'){
      const next=makeRoute(v,draft.origin,draft.dest,draft.cap);for(const key of ['id','idle','idleUse','idleCost','om','maxCap','enabled'])next[key]=draft[key];
      draft=next;renderEditor();
    }else{draft[k]=k==='transport'?Number(v):v;
      if(draft.type==='industry'&&['sourceUnit','destUnit'].includes(k)){draft.process='custom';const p=document.querySelector('[data-process]');if(p)p.value='custom';}
      previewDraft();}
  }else if(el.dataset.line!==undefined){
    state.lineOverrides[el.dataset.line]=Math.max(0,Math.min(100,Number(el.value)||0));recommendation=null;$('recommendation').innerHTML='';schedule();
  }else if(el.dataset.compare!==undefined){
    compareOptions[el.dataset.compare]=Math.max(0,Number(el.value)||0);
  }
}
document.addEventListener('input',e=>{
  const el=e.target;if(el.matches('input[data-state],input[data-post],input[data-draft],input[data-line],input[data-compare]'))updateState(el);
});
document.addEventListener('change',e=>{
  const el=e.target;
  if(el.matches('[data-process]')&&draft){const p=PROCESSES.find(v=>v.id===el.value);draft.process=p.id;
    if(p.unit!=null){draft.sourceUnit=p.unit;draft.destUnit=p.unit;}renderEditor();return;}
  if(el.matches('select[data-state],select[data-draft],select[data-compare]'))updateState(el);
  if(el.id==='scenario'){state=scenarioState(el.value);state.viewHour=12;result=null;recommendation=null;undo=null;closeEditor();$('recommendation').innerHTML='';renderControls();schedule();}
  if(el.dataset.enable!==undefined){const r=state.routes.find(r=>r.id===el.dataset.enable);if(r)r.enabled=el.checked;renderRoutes();recommendation=null;$('recommendation').innerHTML='';schedule();}
  if(el.id==='objective'){state.objective=el.value;recommendation=null;$('recommendation').innerHTML='';}
  if(el.id==='target'){state.target=num(el.value);recommendation=null;$('recommendation').innerHTML='';}
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button,[data-hour]');if(!b)return;
  if(b.dataset.mobile){mobilePanel(b.dataset.mobile);return;}
  if(b.dataset.edit){openEditor(b.dataset.edit);return;}
  if(b.dataset.inspect!==undefined){showLine(Number(b.dataset.inspect));$('line-info').scrollTop=0;return;}
  if(b.dataset.pick){pick=b.dataset.pick;renderEditor();return;}
  if(b.dataset.hour!==undefined){setHour(Number(b.dataset.hour));return;}
  switch(b.id){
    case 'precise-mode':mode('precise');break;
    case 'poster-mode':mode('poster');break;
    case 'reset':state=scenarioState(state.preset);closeEditor();recommendation=null;undo=null;$('recommendation').innerHTML='';renderControls();schedule();break;
    case 'add-map':case 'add-side':openEditor();break;
    case 'close-editor':closeEditor();break;
    case 'save-route':saveRoute();break;
    case 'delete-route':state.routes=state.routes.filter(r=>r.id!==editId);closeEditor();renderRoutes();recommendation=null;$('recommendation').innerHTML='';schedule();break;
    case 'close-line':$('line-info').hidden=true;break;
    case 'zoom-in':map.scaleBy(1.3);break;
    case 'zoom-out':map.scaleBy(1/1.3);break;
    case 'map-home':map.reset();break;
    case 'play':playing?stop():play();break;
    case 'method':method();break;
    case 'help':help();break;
    case 'compare':openCompare();break;
    case 'run-compare':requestCompare();break;
    case 'close-dialog':$('info-dialog').close();break;
    case 'optimize':
      requestRecommendation();break;
    case 'apply-rec':
      if(!recommendation)return;undo=structuredClone(state.routes);state.routes=recommendation.routes.filter(r=>r.cap>1e-6).map(r=>({...r,enabled:true}));
      closeDialog('ai-dialog');renderRoutes();schedule();$('recommendation').innerHTML='<button id="undo-rec" class="full">이전 조합 복원</button>';break;
    case 'undo-rec':if(undo){state.routes=undo;undo=null;renderRoutes();schedule();$('recommendation').innerHTML='';}break;
    case 'evaluate':
      const q=++evaluationSeq;$('evaluation-output').innerHTML='<p class="hint">개별 평가 중입니다.</p>';
      worker.postMessage({id:q,kind:'evaluate',state:structuredClone(state)});break;
  }
});
function setHour(h){
  state.viewHour=Math.max(0,Math.min(23,Math.round(h)));renderTime();renderMap();renderChart();
  if(state.mode==='precise'&&result?.status==='optimal'){
    const open=[...document.querySelectorAll('#result-body details')].map(d=>d.open);
    renderAllResults();document.querySelectorAll('#result-body details').forEach((d,i)=>d.open=open[i]||false);
  }else if(state.mode==='poster')renderPoster();
}
function mobilePanel(name){
  if(name==='map'&&matchMedia('(max-width:720px)').matches)window.scrollTo({top:0,behavior:'smooth'});
}
function stop(){playing=false;clearInterval(playTimer);$('play').textContent='▶ 재생';}
function play(){playing=true;$('play').textContent='Ⅱ 일시정지';playTimer=setInterval(()=>setHour((state.viewHour+1)%24),1800/num($('speed').value));}
$('hour').addEventListener('input',e=>setHour(Number(e.target.value)));
$('speed').addEventListener('change',()=>{if(playing){stop();play();}});
$('chart').addEventListener('click',e=>{const g=e.target.closest('[data-hour]');if(g)setHour(Number(g.dataset.hour));});

const quickCaps={compute:20,industry:15,logistics:5,thermal:8,swap:15,battery:10};
function updateMapSummary(){
  const h=result?.hours?.[state.viewHour];
  if(!h)return;
  const input=(h.inputs||[]).reduce((a,b)=>a+b,0);
  $('map-used').textContent=unit(input,'MW');
  $('map-delivered').textContent=unit(h.shifted||0,'MW');
  $('map-new').textContent=unit(h.newMW||0,'MW');
  const net=state.mode==='poster'?poster(post).net:result.net;
  $('map-net').textContent=won(net);
  $('map-net').classList.toggle('negative',net<0);
  $('experiment-name').textContent=state.mode==='poster'?'포스터 재현':(featured.find(v=>v[0]===state.preset)?.[1]||SCENARIOS.find(v=>v[0]===state.preset)?.[1]||'사용자 실험');
  $('experiment-summary').textContent=state.origin+' → '+state.dest+' · '+String(state.viewHour).padStart(2,'0')+':00';
}
function renderQuickControls(){
  const precise=state.mode==='precise';
  document.querySelector('.technology-tray').hidden=!precise;
  $('open-ai').disabled=!precise;
  $('tech-choices').innerHTML=TYPES.map(t=>{
    const active=state.routes.some(r=>r.type===t.id&&r.origin===state.origin&&r.dest===state.dest&&r.enabled!==false);
    return '<button class="tech-choice '+(active?'active':'')+'" data-tech="'+t.id+'" style="--tech:'+t.color+'"><span class="tech-icon">'+t.icon+'</span><span>'+esc(t.name)+'</span><small>'+(active?'적용 중':'원리 보기')+'</small></button>';
  }).join('');
  $('active-routes').innerHTML=state.routes.filter(r=>r.enabled!==false).map(r=>{
    const t=TYPES.find(t=>t.id===r.type);
    return '<button class="route-pill" data-explain="'+esc(r.id)+'"><i class="dot" style="background:'+t.color+'"></i>'+esc(t.name)+' '+fmt(r.cap)+' MW</button>';
  }).join('');
}
function quickApply(type){
  if(state.mode!=='precise')return;
  const prior=state.routes.find(r=>r.type===type&&r.origin===state.origin&&r.dest===state.dest&&r.enabled!==false);
  if(prior){explainRoute(prior.id);return;}
  previewRoute=makeRoute(type,state.origin,state.dest,quickCaps[type]||10);
  explaining=null;techPending=false;renderGuide();openDialog('tech-dialog');
}
function explainType(type){quickApply(type);}
function explainRoute(id){
  const r=state.routes.find(v=>v.id===id);if(!r)return;
  explaining=id;previewRoute=structuredClone(r);techPending=false;renderGuide();openDialog('tech-dialog');
}
function renderGuide(){
  const r=state.routes.find(v=>v.id===explaining)||previewRoute;if(!r)return;
  const t=TYPES.find(v=>v.id===r.type),story=GUIDES[r.type];
  const applied=state.routes.some(v=>v.id===r.id&&v.enabled!==false);
  $('tech-title').textContent=t.name+' 작동 원리';
  const tech=technology(r),idle=Math.min(num(r.cap),num(r.idle)*num(r.idleUse)/100);
  const cost=idle*capitalRate(r,true)+(num(r.cap)-idle)*capitalRate(r);
  $('tech-explain').innerHTML='<div class="guide-status '+(applied?'is-applied':'')+'">'+(applied?'지도에 적용 중':'미적용 · 원리 미리보기')+'</div>'+
    '<p class="dialog-intro">'+esc(story.intro)+'</p><div class="story-flow" style="--tech:'+t.color+'">'+
    story.steps.map((s,i)=>'<div class="story-node"><b>'+story.icons[i]+'</b><span>'+esc(s)+'</span></div>').join('')+
    '<i class="story-packet" aria-hidden="true"></i></div>'+
    '<div class="guide-sections">'+story.sections.map(([title,body])=>'<section><h3>'+esc(title)+'</h3><p>'+esc(body)+'</p></section>').join('')+'</div>'+
    '<div class="guide-example"><b>현재 설정으로 보는 환산 예시</b><p>'+
    (r.type==='battery'?'배터리는 충전량과 저장 상태, 방전 효율을 시간별로 계산합니다.':
      '출발지에서 1 MWh를 투입하면 제약 적용 전 환산량은 약 '+fmt(tech.factor,3)+' MWh입니다.')+
    ' 실제 도달량은 수요와 가동 시간, 설비 및 송전 한도에 따라 더 적을 수 있습니다.</p></div>'+
    '<div class="guide-sections"><section><h3>손익에는 어떻게 반영되나요?</h3><p>투자비와 연간 운영비를 구분합니다. 신규 수요에 실제 공급할 수 있는 전력의 기회가치와 선택한 출력제어 감소 편익을 계산하고, 기준 대비 추가 비용을 차감합니다. 여러 기술을 함께 적용하면 동일한 잉여와 기존 부하를 중복 사용하지 않습니다. 연간 순편익과 할인한 순현재가치는 결과 보기에서 확인하세요.</p></section></div>'+
    '<details class="guide-params" open><summary>현재 적용할 조건과 비용</summary>'+
    row('경로',r.origin+' → '+r.dest)+row('설정 용량',unit(r.cap,'MW'))+row('기존 자원 활용 / 신규',fmt(idle)+' / '+fmt(num(r.cap)-idle)+' MW')+
    row('초기 투자비 추정',won(cost))+row('연간 고정 운영비',won(num(r.cap)*num(r.om)))+
    row('최대 환산계수',fmt(tech.factor,3))+row('시간 지연',unit(tech.delay,'h'))+
    (Number.isFinite(tech.max)?row('기술 처리 상한',unit(tech.max,'MW')):'')+
    FIELDS[r.type].map(([k,label,u,v])=>row(label,k==='transport'?(Number(r[k])?'물리적 운송':'기존 계통'):unit(Number(r[k]??v),u,3))).join('')+
    '<p class="hint">기본값은 실험 가정입니다. 적용 전 조건 수정에서 변경할 수 있습니다. 실제 운영량은 수요, 시간, 잉여전력과 계통 제약에 따라 달라집니다.</p></details>';
  $('tech-toggle').textContent=applied?'적용 취소':'적용하기';
  $('tech-toggle').className=applied?'danger':'primary';
  $('tech-edit').textContent=applied?'용량·상세 수정':'적용 전 조건 수정';
  fillTechEffect();
}
function fillTechEffect(){
  if(!explaining){$('tech-effect').innerHTML='<b>미리보기</b><p>적용하면 현재 시간의 투입량과 도달·대체량을 계산합니다. 선택만으로 지도 상태는 바뀌지 않습니다.</p>';return;}
  const i=result?.routes?.findIndex(r=>r.id===explaining)??-1,h=result?.hours?.[state.viewHour];
  if(techPending||i<0||!h){$('tech-effect').textContent='적용 결과를 계산하고 있습니다.';return;}
  const r=result.routes[i],delivered=r.type==='battery'&&!Number(r.transport)?h.discharge?.[i]:h.outputs[i];
  $('tech-effect').innerHTML='<b>현재 시간의 계산 결과</b>'+row('출발지 투입',unit(h.inputs[i]||0,'MW'))+
    row('도달·대체',unit(delivered||0,'MW'))+
    '<p class="hint">지연과 계통 제약으로 지금은 0일 수 있습니다. 지도 아래 시간 막대로 확인하세요.</p>';
}
function openDialog(id){const d=$(id);if(!d.open)d.showModal();}
function closeDialog(id){const d=$(id);if(d.open)d.close();}
const featured=[['poster','기준 실험','호남 잉여와 수도권 공급 제약'],['surplus','잉여전력 증가','재생 발전이 늘어나는 상황'],
  ['demand','수도권 수요 급증','신규 데이터센터 수요 확대'],['delay','송전망 건설 지연','기존 선로 여유 감소'],['budget','예산 제한','투자비를 제한한 실험']];
function selectPreset(id){
  setupPreset=id;setupState=scenarioState(id);setupState.routes=[];setupState.mode='precise';
  $('quick-scenario').value=id;
  const a=setupState.regions[setupState.origin];
  $('quick-surplus').value=Math.max(0,a.renew+a.firm-a.local);
  $('quick-corridor').value=setupState.corridor;
  $('quick-demand').value=setupState.regions[setupState.dest].new;
  document.querySelectorAll('[data-preset]').forEach(b=>{const on=b.dataset.preset===id;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));});
}
function openSetup(first=false){
  stop();closeEditor();closeLineInfo();
  $('quick-scenario').innerHTML=SCENARIOS.map(([id,n])=>'<option value="'+id+'">'+esc(n)+'</option>').join('');
  $('preset-cards').innerHTML=featured.map(([id,n,d])=>'<button class="preset-card" data-preset="'+id+'"><b>'+esc(n)+'</b><small>'+esc(d)+'</small></button>').join('');
  selectPreset(hasStarted?state.preset:'poster');
  $('close-setup').hidden=!hasStarted;
  openDialog('setup-dialog');
}
function closeLineInfo(){if($('line-info').open)$('line-info').close();$('line-info').hidden=true;}
function startExperiment(){
  if(!setupState)return;
  const a=setupState.regions[setupState.origin],surplus=num($('quick-surplus').value);
  a.renew=Math.max(0,a.local+surplus-a.firm);
  setupState.corridor=num($('quick-corridor').value);
  setupState.regions[setupState.dest].new=num($('quick-demand').value);
  state=structuredClone(setupState);state.viewHour=12;state.mode='precise';state.routes=[];
  result=null;shown=null;recommendation=null;undo=null;explaining=null;hasStarted=true;
  closeDialog('setup-dialog');mode('precise');renderQuickControls();map.reset();schedule();
}
function requestRecommendation(){
  recSeq++;recommendation=null;
  $('recommendation').innerHTML='<p class="hint">현재 조건의 최적 조합을 계산하고 있습니다.</p>';
  worker.postMessage({id:recSeq,kind:'recommend',state:structuredClone(state)});
}
$('preset-cards').addEventListener('click',e=>{const b=e.target.closest('[data-preset]');if(b)selectPreset(b.dataset.preset);});
$('quick-scenario').addEventListener('change',e=>selectPreset(e.target.value));
$('start-experiment').addEventListener('click',startExperiment);
$('restart').addEventListener('click',()=>openSetup());
$('close-setup').addEventListener('click',()=>closeDialog('setup-dialog'));
$('setup-dialog').addEventListener('cancel',e=>{if(!hasStarted)e.preventDefault();});
$('open-details').addEventListener('click',()=>{renderControls();openDialog('details-dialog');});
for(const id of ['close-details','details-done'])$(id).addEventListener('click',()=>closeDialog('details-dialog'));
$('open-results').addEventListener('click',()=>openDialog('results-dialog'));
$('close-results').addEventListener('click',()=>closeDialog('results-dialog'));
$('open-ai').addEventListener('click',()=>{if(state.mode==='precise'){openDialog('ai-dialog');requestRecommendation();}});
$('close-ai').addEventListener('click',()=>closeDialog('ai-dialog'));
$('tech-choices').addEventListener('click',e=>{const b=e.target.closest('[data-tech]');if(b)quickApply(b.dataset.tech);});
$('active-routes').addEventListener('click',e=>{const b=e.target.closest('[data-explain]');if(b)explainRoute(b.dataset.explain);});
for(const id of ['close-tech','tech-done'])$(id).addEventListener('click',()=>closeDialog('tech-dialog'));
$('tech-edit').addEventListener('click',()=>{const id=explaining,initial=previewRoute;closeDialog('tech-dialog');openEditor(id,initial);});
$('tech-toggle').addEventListener('click',()=>{
  const r=state.routes.find(v=>v.id===explaining)||previewRoute;if(!r)return;
  const applied=state.routes.some(v=>v.id===r.id&&v.enabled!==false);
  if(applied){state.routes=state.routes.filter(v=>v.id!==r.id);previewRoute=structuredClone(r);explaining=null;techPending=false;}
  else{state.routes.push(structuredClone(r));explaining=r.id;techPending=true;}
  renderRoutes();schedule();renderGuide();
});
$('close-line').addEventListener('click',closeLineInfo);
$('editor').addEventListener('cancel',e=>{e.preventDefault();closeEditor();});
$('line-info').addEventListener('cancel',e=>{e.preventDefault();closeLineInfo();});
renderControls();renderTime();renderQuickControls();schedule();openSetup(true);
