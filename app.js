import {clone,example,validateGrid,solveGrid,candidateResults,LIMITS} from './model.js';
import {lineFromSpec} from './reference-data.js';

const $=id=>document.getElementById(id);
const fmt=(n,d=1)=>Number.isFinite(n)?n.toLocaleString('ko-KR',{maximumFractionDigits:d}):'—';
const mw=n=>fmt(n)+' MW';
const krw=n=>Math.abs(n)>=1e8?fmt(n/1e8,2)+' 억 원':fmt(n,0)+' 원';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const storageKey='virtual-grid-lab-v2';
let grid=example(),selected={kind:'line',id:'L11'},placing=false,drag=null,history=[],result=null,baseline=null;
try {const saved=localStorage.getItem(storageKey);if(saved)grid=validateGrid(JSON.parse(saved));} catch {}
if(grid.scenario&&Array.from($('preset').options).some(o=>o.value===grid.scenario))$('preset').value=grid.scenario;
if(!grid.lines.some(l=>l.id===selected.id))selected={kind:'node',id:grid.nodes[0].id};
try {
  const legacy=localStorage.getItem('virtual-grid-lab-v1');
  if(legacy){
    validateGrid(JSON.parse(legacy));$('legacy').hidden=false;
    $('legacy').onclick=()=>{if(confirm('이전 브라우저 설계를 복원할까요? 현재 설계는 되돌리기로 복구할 수 있습니다.'))change(g=>{
      const old=validateGrid(JSON.parse(legacy));for(const k of Object.keys(g))delete g[k];Object.assign(g,old);
      selected={kind:'node',id:g.nodes[0].id};
    });};
  }
}catch{}
const diagram=$('diagram');
const guideSteps=[
  {title:'예시 계통을 골라 보세요',text:'예시 계통에서 여름 피크나 낮 재생 과잉을 선택하면 공급량과 미공급량이 바뀝니다.',action:'예시 선택으로 이동'},
  {title:'어느 선로가 바쁜지 확인하세요',text:'빨간 선은 용량의 90% 이상을 사용합니다. 가장 많이 사용 중인 선로를 선택해 용량과 흐름을 살펴보세요.',action:'혼잡 선로 살펴보기'},
  {title:'새 선로의 효과를 비교하세요',text:'미건설 선로 평가를 누르면 후보별 공급 변화와 연간 순편익을 볼 수 있습니다. 건설 적용 후 결과를 비교해 보세요.',action:'후보 선로 평가하기'}
];
let guideStep=0,guideOpen=true;
try{guideOpen=localStorage.getItem('virtual-grid-guide-collapsed')!=='yes';}catch{}
function moveTo(el){el?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});}
function renderGuide(){
  $('guide-body').hidden=!guideOpen;
  $('guide-toggle').setAttribute('aria-expanded',String(guideOpen));
  $('guide-toggle').textContent=guideOpen?'안내 접기':'시작 안내 열기';
  const s=guideSteps[guideStep];
  $('guide-title').textContent=s.title;$('guide-text').textContent=s.text;$('guide-action').textContent=s.action;
  $('guide-progress').textContent=(guideStep+1)+' / '+guideSteps.length+' 단계';
  $('guide-prev').disabled=guideStep===0;
  $('guide-next').textContent=guideStep===guideSteps.length-1?'안내 마치기':'다음 단계';
  document.querySelectorAll('.guide-steps li').forEach((el,i)=>{
    if(i===guideStep)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
  });
}
function setGuideOpen(open){
  guideOpen=open;if(!open)$('guide-return').hidden=true;
  try{localStorage.setItem('virtual-grid-guide-collapsed',open?'no':'yes');}catch{}renderGuide();
}
$('guide-toggle').onclick=()=>{if(!guideOpen)guideStep=0;setGuideOpen(!guideOpen);};
$('guide-prev').onclick=()=>{guideStep=Math.max(0,guideStep-1);renderGuide();};
$('guide-next').onclick=()=>{if(guideStep===guideSteps.length-1)setGuideOpen(false);else{guideStep++;renderGuide();}};
$('guide-action').onclick=()=>{
  if(guideStep===0){moveTo($('preset'));$('preset').focus({preventScroll:true});}
  else if(guideStep===1){
    const busiest=grid.lines.filter(l=>l.enabled&&result?.lines[l.id]).sort((a,b)=>result.lines[b.id].loading-result.lines[a.id].loading)[0];
    if(busiest){selected={kind:'line',id:busiest.id};placing=false;draw();renderEditor();moveTo($('editor'));}
    else {showNote('사용 중인 선로가 없습니다. 선로 목록에서 선로를 켜세요.');moveTo($('diagram'));}
  }else {moveTo($('investment'));$('evaluate').click();}
};
if('IntersectionObserver' in window){
  const observer=new IntersectionObserver(entries=>{
    $('guide-return').hidden=entries[0].isIntersecting||!guideOpen;
  },{threshold:0});
  observer.observe(document.querySelector('.welcome-guide'));
}
$('guide-return').onclick=()=>{moveTo(document.querySelector('.welcome-guide'));$('guide-toggle').focus({preventScroll:true});};
renderGuide();
function remember(){history.push(clone(grid));if(history.length>40)history.shift();$('undo').disabled=!history.length;}
function persist(){try{localStorage.setItem(storageKey,JSON.stringify(grid));}catch{}}
function nextId(prefix,items){let i=1;while(items.some(x=>x.id===prefix+i))i++;return prefix+i;}
function lineName(l){const name=id=>grid.nodes.find(n=>n.id===id)?.name??id;return name(l.from)+' ↔ '+name(l.to);}
function field(label,name,value,{min=0,max=10000,step='any',type='number',full=false}={}){
  return '<label class="field'+(full?' full':'')+'">'+esc(label)+'<input name="'+esc(name)+'" type="'+type+
    '" value="'+esc(value)+'" '+(type==='number'?'min="'+min+'" max="'+max+'" step="'+step+'"':'maxlength="40"')+' required></label>';
}
function nodeOptions(chosen){
  return grid.nodes.map(n=>'<option value="'+esc(n.id)+'" '+(n.id===chosen?'selected':'')+'>'+esc(n.name)+'</option>').join('');
}
function renderEditor(){
  const host=$('editor');let n=selected.kind==='node'?grid.nodes.find(x=>x.id===selected.id):null;
  let l=selected.kind==='line'?grid.lines.find(x=>x.id===selected.id):null;
  if(selected.kind==='newNode') n={name:'새 모선',generation:0,cost:180.01,demand:0,value:1673,x:selected.x,y:selected.y};
  if(selected.kind==='newLine') {
    const spec={lengthKm:80,voltageKV:345,currentKA:1.2,powerFactor:.95,rOhmKm:.037,xOhmKm:.367,costPerKm:32};
    l={from:grid.nodes[0].id,to:grid.nodes[1]?.id??'',...lineFromSpec(spec),spec,enabled:false,planned:true};
  }
  if(n){
    const fresh=selected.kind==='newNode';
    host.innerHTML='<h3>'+(fresh?'새 모선':'모선 · '+esc(n.name))+'</h3><p class="form-note">발전 가능량은 최대 발전 전력입니다. 수요와 공급 가치는 이 지점의 필요 전력과 미공급 비용을 나타냅니다.</p><form id="edit-form"><div class="fields">'+
      field('모선 이름','name',n.name,{type:'text',full:true})+
      field('발전 가능량 (MW)','generation',n.generation)+field('발전비 (원/kWh)','cost',n.cost,{max:10000})+
      field('수요 (MW)','demand',n.demand)+field('공급 가치 (원/kWh)','value',n.value,{max:10000})+
      '</div><div class="form-actions"><button class="primary" type="submit">'+(fresh?'모선 추가':'모선 적용')+'</button>'+
      (fresh?'<button type="button" id="cancel-edit">취소</button>':'<button type="button" id="delete-item" class="danger">모선 삭제</button>')+'</div></form>';
    $('edit-form').onsubmit=e=>{
      e.preventDefault();const f=new FormData(e.currentTarget),name=String(f.get('name')).trim();
      if(!name)return;
      change(g=>{
        const values={name,generation:+f.get('generation'),cost:+f.get('cost'),demand:+f.get('demand'),value:+f.get('value')};
        if(fresh){const id=nextId('N',g.nodes);g.nodes.push({id,x:n.x,y:n.y,...values});selected={kind:'node',id};}
        else Object.assign(g.nodes.find(x=>x.id===n.id),values);
      });
    };
    if(!fresh)$('delete-item').onclick=()=>{
      if(grid.nodes.length<=1){showNote('모선은 하나 이상 필요합니다.');return;}
      if(confirm('이 모선과 연결된 선로를 함께 삭제할까요?'))change(g=>{
        g.nodes=g.nodes.filter(x=>x.id!==n.id);g.lines=g.lines.filter(x=>x.from!==n.id&&x.to!==n.id);selected={kind:'node',id:g.nodes[0].id};
      });
    };
  }else if(l){
    const fresh=selected.kind==='newLine';
    host.innerHTML='<h3>'+(fresh?'새 선로 후보':esc(lineName(l)))+'</h3><p class="form-note">용량은 전달 한도입니다. 거리와 전압을 바탕으로 계산하거나 직접 입력할 수 있습니다.</p><form id="edit-form"><div class="fields">'+
      '<label class="field">시작 모선<select name="from">'+nodeOptions(l.from)+'</select></label>'+
      '<label class="field">끝 모선<select name="to">'+nodeOptions(l.to)+'</select></label>'+
      field('용량 (MW)','capacity',l.capacity,{min:1})+
      field('건설비 (억 원)','capital',l.capital,{max:100000})+
      field('리액턴스 (pu)','reactance',l.reactance,{min:.000001,max:2})+
      field('저항 (pu)','resistance',l.resistance,{max:1})+'</div>'+
      '<label class="check"><input type="checkbox" name="manual" '+(!l.spec?'checked':'')+'> 계산값 직접 입력</label>'+
      '<details class="settings" id="physical"><summary>전압·거리로 선로값 계산</summary><div class="fields">'+
      field('거리 (km)','lengthKm',l.spec?.lengthKm??80,{min:1,max:1000})+
      field('전압 (kV)','voltageKV',l.spec?.voltageKV??345,{min:1,max:1200})+
      field('전류 한도 (kA)','currentKA',l.spec?.currentKA??1.2,{min:.001,max:20})+
      field('역률','powerFactor',l.spec?.powerFactor??.95,{min:.1,max:1})+
      field('저항 (Ω/km)','rOhmKm',l.spec?.rOhmKm??.037,{min:0,max:10})+
      field('리액턴스 (Ω/km)','xOhmKm',l.spec?.xOhmKm??.367,{min:.001,max:10})+
      field('건설 단가 (억 원/km)','costPerKm',l.spec?.costPerKm??32,{min:0,max:1000})+
      '</div></details>'+
      '<label class="check"><input type="checkbox" name="enabled" '+(l.enabled?'checked':'')+'> '+(l.planned?'건설하여 사용':'선로 사용')+'</label>'+
      '<p class="form-note">'+(l.planned?'신설 선로의 건설비가 연간 비용에 반영됩니다.':'기존 선로의 건설비는 매몰비용으로 처리합니다.')+'</p>'+
      '<div class="form-actions"><button class="primary" type="submit">'+(fresh?'후보 추가':'선로 적용')+'</button>'+
      (fresh?'<button type="button" id="cancel-edit">취소</button>':'<button type="button" id="delete-item" class="danger">선로 삭제</button>')+'</div></form>';
    const form=$('edit-form'), names=['lengthKm','voltageKV','currentKA','powerFactor','rOhmKm','xOhmKm','costPerKm'];
    const readSpec=()=>Object.fromEntries(names.map(k=>[k,+form.elements[k].value]));
    const sync=()=>{
      const manual=form.elements.manual.checked;
      for(const k of ['capacity','reactance','resistance','capital'])form.elements[k].readOnly=!manual;
      for(const k of names)form.elements[k].disabled=manual;
      if(!manual&&names.every(k=>form.elements[k].validity.valid)){
        const v=lineFromSpec(readSpec());
        for(const k of ['capacity','reactance','resistance','capital'])form.elements[k].value=k==='capital'&&!l.planned?0:v[k];
      }
    };
    form.addEventListener('input',sync);sync();
    form.onsubmit=e=>{
      e.preventDefault();const f=new FormData(e.currentTarget);
      if(f.get('from')===f.get('to')){showNote('서로 다른 모선을 선택하세요.');return;}
      change(g=>{
        const values={from:f.get('from'),to:f.get('to'),capacity:+f.get('capacity'),capital:+f.get('capital'),
          reactance:+f.get('reactance'),resistance:+f.get('resistance'),enabled:f.has('enabled')};
        if(!f.has('manual'))values.spec=readSpec();
        if(fresh){const id=nextId('L',g.lines);g.lines.push({id,planned:true,...values});selected={kind:'line',id};}
        else {const target=g.lines.find(x=>x.id===l.id);delete target.spec;Object.assign(target,values);}
      });
    };
    if(!fresh)$('delete-item').onclick=()=>{if(confirm('선로를 설계에서 삭제할까요?'))change(g=>{
      g.lines=g.lines.filter(x=>x.id!==l.id);selected={kind:'node',id:g.nodes[0].id};
    });};
  }else host.innerHTML='<p class="muted">배치도에서 모선 또는 선로를 선택하세요.</p>';
  if($('cancel-edit'))$('cancel-edit').onclick=()=>{selected={kind:'node',id:grid.nodes[0].id};placing=false;renderEditor();draw();};
}
function renderSettings(){
  const s=grid.settings;
  $('settings-form').innerHTML='<p class="form-note">같은 계통 상태가 지속된다고 보는 시간과 투자비를 나누어 계산할 조건입니다.</p><div class="fields">'+field('연간 적용 시간 (h)','hours',s.hours,{max:8760})+
    field('사업 수명 (년)','years',s.years,{min:1,max:100,step:1})+
    field('할인율 (%)','discount',s.discount,{max:50})+field('연 유지비율 (%)','maintenance',s.maintenance,{max:30})+
    '</div><button type="submit">경제성 설정 적용</button>';
  $('settings-form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.currentTarget);change(g=>{
    g.settings={hours:+f.get('hours'),years:+f.get('years'),discount:+f.get('discount'),maintenance:+f.get('maintenance')};
  });};
}
function showNote(message,error=false){$('calculation-note').textContent=message;$('calculation-note').classList.toggle('error',error);}
function change(fn){
  const previous=clone(grid),oldSelection=selected;
  try{
    fn(grid);validateGrid(grid);history.push(previous);if(history.length>40)history.shift();placing=false;
    persist();render();
  }catch(e){grid=previous;selected=oldSelection;showNote(e.message,true);}
}
function xy(e){
  const point=diagram.createSVGPoint();point.x=e.clientX;point.y=e.clientY;
  const p=point.matrixTransform(diagram.getScreenCTM().inverse());
  return {x:Math.max(25,Math.min(975,p.x)),y:Math.max(25,Math.min(535,p.y))};
}
function draw(){
  const positions=new Map(grid.nodes.map(n=>[n.id,n]));
  const pairKey=l=>[l.from,l.to].sort().join('|');
  const groups=new Map();for(const l of grid.lines){const k=pairKey(l);groups.set(k,(groups.get(k)||[]).concat(l.id));}
  let edges='',labels='';
  for(const l of grid.lines){
    const a=positions.get(l.from),b=positions.get(l.to),v=result?.lines[l.id];
    const dx=b.x-a.x,dy=b.y-a.y,len=Math.max(1,Math.hypot(dx,dy)),nx=-dy/len,ny=dx/len;
    const group=groups.get(pairKey(l)),offset=(group.indexOf(l.id)-(group.length-1)/2)*36;
    const cx=(a.x+b.x)/2+nx*offset,cy=(a.y+b.y)/2+ny*offset;
    const path='M '+a.x+' '+a.y+' Q '+cx+' '+cy+' '+b.x+' '+b.y;
    const reverse='M '+b.x+' '+b.y+' Q '+cx+' '+cy+' '+a.x+' '+a.y;
    const active=l.enabled,loading=v?.loading??0,flow=v?.flow??0,chosen=selected.kind==='line'&&selected.id===l.id;
    const color=!active?(l.planned?'#78b8f8':'#536473'):loading>=.9?'#ff8075':Math.abs(flow)>.01?'#4db69f':'#607888';
    edges+='<g data-edge="'+esc(l.id)+'"><path class="edge-hit" d="'+path+'"/>'+
      (chosen?'<path d="'+path+'" fill="none" stroke="#d2f7ec" stroke-width="11" opacity=".23"/>':'')+
      '<path class="edge" d="'+path+'" stroke="'+color+'" stroke-width="'+(active?3+Math.min(1,loading)*4:2)+'" '+
      (!active?'stroke-dasharray="9 8"':'')+'/>'+
      (active&&Math.abs(flow)>.01?'<path class="edge flow-line" d="'+(flow>=0?path:reverse)+'" stroke="'+(loading>=.9?'#ffd0c6':'#b3ffe7')+'" stroke-width="3"/>':'')+
      '</g>';
    const tx=.25*a.x+.5*cx+.25*b.x,ty=.25*a.y+.5*cy+.25*b.y;
    const label=active?l.id+' · '+fmt(Math.abs(flow),0)+' / '+fmt(l.capacity,0):l.id+' · '+(l.planned?'후보':'중지');
    const width=Math.max(72,label.length*8.6+18);
    labels+='<g class="edge-label" data-edge="'+esc(l.id)+'"><rect x="'+(tx-width/2)+'" y="'+(ty-12)+'" width="'+width+'" height="24" rx="8" '+
      (chosen?'style="stroke:#66e5c3"':'')+'/><text x="'+tx+'" y="'+ty+'">'+esc(label)+'</text></g>';
  }
  const buses=grid.nodes.map(n=>{
    const v=result?.nodes.find(x=>x.id===n.id),chosen=selected.kind==='node'&&selected.id===n.id;
    const kind=n.generation>0&&n.demand>0?'M':n.generation>0?'G':n.demand>0?'D':'T';
    const color=kind==='G'?'#66e5c3':kind==='D'?'#ffad91':kind==='M'?'#bdadff':'#78b8f8';
    const labelX=Math.max(78,Math.min(922,n.x)),labelY=n.y>490?n.y-42:n.y+42;
    return '<g class="bus" data-node="'+esc(n.id)+'" tabindex="0" role="button" aria-label="'+esc(n.name)+' 편집">'+
      (chosen?'<circle cx="'+n.x+'" cy="'+n.y+'" r="27" fill="none" stroke="#66e5c3" stroke-width="2"/>':'')+
      '<circle cx="'+n.x+'" cy="'+n.y+'" r="20" fill="#122331" stroke="'+color+'" stroke-width="3"/>'+
      '<text x="'+n.x+'" y="'+(n.y+5)+'" fill="'+color+'" font-size="15" font-weight="800">'+kind+'</text>'+
      '<text class="bus-name" x="'+labelX+'" y="'+labelY+'">'+esc(n.name)+'</text>'+
      '<text class="bus-sub" x="'+labelX+'" y="'+(labelY+17)+'">'+esc('발전 '+fmt(v?.generation??0,0)+' · 공급 '+fmt(v?.served??0,0)+' MW')+'</text></g>';
  }).join('');
  diagram.innerHTML=edges+labels+buses;
  diagram.parentElement.classList.toggle('placing',placing);
  $('place-center').hidden=!placing;
  $('mode-hint').textContent=placing?'배치할 위치를 배치도에서 선택하세요.':'원은 모선, 선은 송전선입니다. 선택하면 설계 편집에서 값을 바꿀 수 있습니다.';
}
function render(){
  try{
    if(grid.scenario&&Array.from($('preset').options).some(o=>o.value===grid.scenario))$('preset').value=grid.scenario;
    $('reference-link').href='./references.html'+(grid.scenario?'?scenario='+encodeURIComponent(grid.scenario):'');
    result=solveGrid(grid);
    const base=clone(grid);base.lines.forEach(l=>{if(l.planned)l.enabled=false;});baseline=solveGrid(base);
    $('metric-served').textContent=mw(result.delivered);$('metric-demand').textContent='전체 수요 '+mw(result.demand);
    $('metric-unserved').textContent=mw(result.unserved);$('metric-loss').textContent=mw(result.loss);
    const delta=result.net-baseline.net;
    $('metric-benefit').textContent=krw(delta);
    $('metric-benefit').className=delta<-.01?'negative':'positive';
    const imbalance=Math.abs(result.balance);
    const busiest=grid.lines.filter(l=>l.enabled&&result.lines[l.id]).sort((a,b)=>result.lines[b.id].loading-result.lines[a.id].loading)[0];
    const loading=busiest?result.lines[busiest.id].loading:0;
    $('situation-text').textContent='미공급 '+mw(result.unserved)+' · '+(busiest&&loading>0?
      '가장 바쁜 선로는 '+lineName(busiest)+' ('+fmt(loading*100)+'%)':'현재 흐르는 선로가 없습니다')+
      (loading>=.9?' · 용량에 가까운 선로를 살펴보세요.':'.');
    showNote('발전 '+mw(result.generation)+' = 공급 '+mw(result.delivered)+' + 손실 '+mw(result.loss)+
      ' · 수지 오차 '+fmt(imbalance,6)+' MW'+(result.lossApproximationExcess>1e-4?
      ' · 손실 근사에서 추가 손실이 발생해 결과 해석에 주의가 필요합니다.':''),
      imbalance>1e-4||result.lossApproximationExcess>1e-4);
    $('line-count').textContent=grid.lines.length+'개 선로';
    $('line-table').innerHTML=grid.lines.map(l=>{
      const v=result.lines[l.id],chosen=selected.kind==='line'&&selected.id===l.id;
      return '<tr class="'+(chosen?'selected-row':'')+'"><td><button type="button" data-edit-line="'+esc(l.id)+'">'+esc(lineName(l))+'</button></td>'+
        '<td><span class="status-tag '+(l.planned?'planned':'')+'">'+(l.planned?'신설 후보':'기존')+'</span></td>'+
        '<td>'+mw(l.capacity)+'</td><td>'+mw(Math.abs(v?.flow??0))+'</td><td>'+fmt((v?.loading??0)*100)+'%</td>'+
        '<td>'+mw(v?.loss??0)+'</td><td><input type="checkbox" data-toggle-line="'+esc(l.id)+'" aria-label="'+esc(lineName(l))+' 사용" '+(l.enabled?'checked':'')+'></td></tr>';
    }).join('');
    $('candidates').textContent='설계가 바뀌면 미건설 선로를 다시 평가하세요.';
    $('undo').disabled=!history.length;draw();renderEditor();renderSettings();
  }catch(e){showNote(e.message,true);}
}
diagram.addEventListener('pointerdown',e=>{
  const bus=e.target.closest('[data-node]'),edge=e.target.closest('[data-edge]');
  if(placing&&!bus&&!edge){const p=xy(e);placing=false;selected={kind:'newNode',...p};draw();renderEditor();moveTo($('editor'));return;}
  if(bus){e.preventDefault();const id=bus.dataset.node,n=grid.nodes.find(x=>x.id===id);
    selected={kind:'node',id};placing=false;drag={id,pointer:e.pointerId,start:xy(e),original:clone(grid),x:n.x,y:n.y,moved:false};
    diagram.setPointerCapture(e.pointerId);draw();renderEditor();
  }else if(edge){selected={kind:'line',id:edge.dataset.edge};placing=false;draw();renderEditor();}
});
diagram.addEventListener('pointermove',e=>{
  if(!drag||drag.pointer!==e.pointerId)return;
  const p=xy(e),dx=p.x-drag.start.x,dy=p.y-drag.start.y,n=grid.nodes.find(x=>x.id===drag.id);
  if(Math.hypot(dx,dy)>2)drag.moved=true;
  if(drag.moved){n.x=Math.max(25,Math.min(975,drag.x+dx));n.y=Math.max(25,Math.min(535,drag.y+dy));draw();}
});
function endDrag(e){
  if(!drag||drag.pointer!==e.pointerId)return;
  if(drag.moved){history.push(drag.original);if(history.length>40)history.shift();persist();$('undo').disabled=false;}
  drag=null;
}
diagram.addEventListener('pointerup',endDrag);diagram.addEventListener('pointercancel',endDrag);
diagram.addEventListener('keydown',e=>{
  if(e.key!=='Enter'&&e.key!==' ')return;
  const n=e.target.closest('[data-node]'),l=e.target.closest('[data-edge]');
  if(n||l){e.preventDefault();selected=n?{kind:'node',id:n.dataset.node}:{kind:'line',id:l.dataset.edge};placing=false;draw();renderEditor();}
});
$('add-node').onclick=()=>{
  if(grid.nodes.length>=LIMITS.nodes){showNote('모선은 최대 '+LIMITS.nodes+'개까지 배치할 수 있습니다.',true);return;}
  placing=!placing;selected={kind:'none'};draw();renderEditor();
};
$('place-center').onclick=()=>{placing=false;selected={kind:'newNode',x:500,y:280};draw();renderEditor();moveTo($('editor'));};
$('add-line').onclick=()=>{
  if(grid.nodes.length<2||grid.lines.length>=LIMITS.lines){showNote('선로 추가에 필요한 모선 또는 선로 수 한도를 확인하세요.',true);return;}
  placing=false;selected={kind:'newLine'};draw();renderEditor();
};
$('line-table').addEventListener('click',e=>{
  const b=e.target.closest('[data-edit-line]');if(b){selected={kind:'line',id:b.dataset.editLine};draw();renderEditor();}
});
$('line-table').addEventListener('change',e=>{
  const id=e.target.dataset.toggleLine;if(id)change(g=>{g.lines.find(x=>x.id===id).enabled=e.target.checked;selected={kind:'line',id};});
});
$('undo').onclick=()=>{if(history.length){grid=history.pop();selected={kind:'node',id:grid.nodes[0].id};placing=false;persist();render();}};
function loadExample(){const kind=$('preset').value;change(g=>{
  const next=example(kind);Object.assign(g,next);selected={kind:'line',id:'L11'};
});}
$('reset').onclick=()=>{if(confirm('현재 설계를 선택한 예시로 초기화할까요? 되돌리기로 복원할 수 있습니다.'))loadExample();};
$('preset').onchange=()=>{
  const previous=grid.scenario??'bottleneck';
  const customized=JSON.stringify(grid)!==JSON.stringify(example(previous));
  if(customized&&!confirm('현재 설계를 선택한 예시로 바꿀까요? 되돌리기로 복원할 수 있습니다.')){$('preset').value=previous;return;}
  loadExample();
};
$('export').onclick=()=>{
  const blob=new Blob([JSON.stringify(grid,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download='virtual-grid-design.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$('import').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{if(f.size>1e6)throw Error('설계 파일이 너무 큽니다.');const loaded=validateGrid(JSON.parse(await f.text()));
    change(g=>{for(const k of Object.keys(g))delete g[k];Object.assign(g,loaded);selected={kind:'node',id:g.nodes[0].id};});
  }catch(err){showNote('파일 오류 · '+err.message,true);}finally{e.target.value='';}
};
$('evaluate').onclick=()=>{
  const host=$('candidates');host.textContent='후보 선로를 평가하고 있습니다.';
  requestAnimationFrame(()=>setTimeout(()=>{
    try{
      const rows=candidateResults(grid,result);
      if(!rows.length){host.textContent='평가할 미건설 선로가 없습니다.';return;}
      host.innerHTML='<div class="candidate-list">'+rows.map(r=>{
        const l=grid.lines.find(x=>x.id===r.id);
        return '<div class="candidate"><div><b>'+esc(lineName(l))+'</b><div class="'+(r.benefit>=0?'positive':'negative')+'">연간 순편익 변화 '+krw(r.benefit)+
          ' · 공급 변화 '+mw(r.service)+'</div></div><button type="button" data-build="'+esc(r.id)+'">건설 적용</button></div>';
      }).join('')+'</div>';
    }catch(e){host.textContent=e.message;}
  },0));
};
$('candidates').addEventListener('click',e=>{
  const b=e.target.closest('[data-build]');if(b)change(g=>{g.lines.find(x=>x.id===b.dataset.build).enabled=true;selected={kind:'line',id:b.dataset.build};});
});
render();
