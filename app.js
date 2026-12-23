import {NODES,SINKS,defaultLines,optimize,calibrateLines,MIX_DEFAULTS} from './engine.js';
import {TRANSMISSION_STATS} from './statistics.js';
const $=id=>document.getElementById(id);
let lines=defaultLines(), result, selected=null, running=true, timer;
let mixLabel='';
const freshOrigins=()=>defaultLines().map(()=>({capacity:'기본',km:'기본',r:'기본',x:'기본',congestion:'기본'}));
let origins=freshOrigins();
const fmt=(v,d=1)=>Number(v).toLocaleString('ko-KR',{maximumFractionDigits:d});
const money=v=>{const a=Math.abs(v); return (v<0?'−':'')+(a>=1e8?fmt(a/1e8,2)+'억 원':a>=1e4?fmt(a/1e4,1)+'만 원':fmt(a,0)+'원');};
function number(id,min,max) {
  const raw=Number($(id).value);
  return Math.min(max,Math.max(min,Number.isFinite(raw)?raw:min));
}
function scenario() {
  return {surplus:number('surplus',0,6000),hours:number('duration',.5,24),
    peak:$('peak').checked,premium:number('premium',0,150),price:number('price',0,1000),
    cost:number('cost',0,1000),fee:number('fee',0,100),fixed:number('fixed',0,1e9),
    tariffOn:$('tar-on').checked,tarGen:number('tar-gen',0,100),tarCap:number('tar-cap',0,100),tarOther:number('tar-other',0,100),
    demands:['d-cap','d-cen','d-yeo'].map(id=>number(id,0,10000))};
}
// An intentionally simplified geographic outline, with schematic regional nodes.
const coast='M 319 52 L 333 57 346 51 360 57 375 56 388 65 401 66 412 75 423 79 430 88 440 91 449 103 459 109 466 122 477 130 481 145 489 156 496 173 502 186 504 199 510 211 508 222 515 237 516 248 522 259 518 274 524 286 522 300 515 313 511 326 503 338 495 346 489 360 477 368 467 375 456 387 440 391 429 397 415 393 405 401 391 398 380 404 369 400 355 410 343 410 335 421 324 417 311 425 301 420 290 426 281 417 271 419 261 410 252 412 245 403 236 400 241 387 233 381 239 370 234 362 242 351 240 340 248 331 244 322 253 312 248 301 256 290 252 278 260 269 257 260 264 250 258 241 265 230 254 224 251 214 241 207 244 199 236 193 240 183 248 181 252 171 264 173 268 163 279 166 287 156 294 158 302 149 307 140 311 130 312 119 318 110 313 102 320 93 314 83 321 75 316 65 Z';
function renderMap() {
  const svg=$('map');
  svg.innerHTML=`<defs>
    <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#29435b" stroke-width=".7" opacity=".48"/><circle cx="0" cy="0" r="1.2" fill="#38556c"/></pattern>
    <linearGradient id="land" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#233b4c"/><stop offset="1" stop-color="#152b3b"/></linearGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>
    <clipPath id="landclip"><path d="${coast}"/></clipPath>
  </defs>
  <rect width="760" height="560" fill="#0b1b2c"/><rect width="760" height="560" fill="url(#grid)"/>
  <g fill="#476782" opacity=".65" font-size="11" letter-spacing="2"><text x="95" y="270">서해</text><text x="577" y="260">동해</text><text x="490" y="480">남해</text></g>
  <path d="${coast}" fill="url(#land)" stroke="#49677a" stroke-width="1.5"/>
  <g clip-path="url(#landclip)" fill="none" stroke="#527084" stroke-width="1" opacity=".65" stroke-dasharray="4 4">
    <path d="M250 169L315 190 355 180 402 190 470 171M258 237L306 226 344 248 391 232 430 247 517 228M242 302L290 289 323 310 370 298 416 310 519 287M326 310L347 349 343 420M406 245L414 291 406 333 425 390M371 80L376 125 399 147 401 190"/>
  </g>
  <g fill="#213949" stroke="#49677a" stroke-width="1.2"><path d="M288 482l10 -7 19 -3 15 3 5 6 -11 7 -20 4 -14 -3Z"/><path d="M237 416l7 -3 5 4 -6 5 -6 -2Z M257 432l5 -3 5 4 -7 3Z M274 438l5 -2 3 4 -5 2Z M452 408l7 -2 4 4 -7 3Z M542 194l4 -3 3 5 -4 3Z"/></g>
  <text x="312" y="508" text-anchor="middle" fill="#7893a8" font-size="11">제주권</text>
  <g transform="translate(698 44)" fill="#7391a8"><text x="0" y="0" text-anchor="middle" font-size="11">N</text><path d="M0 8L-5 26 0 22 5 26Z"/></g>
  <g id="network-lines"></g><g id="network-nodes"></g>`;
  const ns='http://www.w3.org/2000/svg';
  const edges=$('network-lines');
  for(let i=0;i<lines.length;i++) {
    const l=lines[i], a=NODES[l.a], b=NODES[l.b], f=result.flow[i], active=Math.abs(f)>.01;
    const from=f>=0?a:b, to=f>=0?b:a;
    const d=`M ${from.x} ${from.y} L ${to.x} ${to.y}`;
    const color=active?(result.loading[i]>.85?'#ffb96e':'#45dfdb'):'#527188';
    const g=document.createElementNS(ns,'g');
    g.setAttribute('class','grid-line');g.setAttribute('tabindex','0');g.setAttribute('role','button');
    g.setAttribute('aria-label',`선로 ${l.id} ${a.name}에서 ${b.name}`);
    g.innerHTML=`${active? `<path d="${d}" stroke="${color}" stroke-width="8" opacity=".23" filter="url(#glow)" fill="none"/>`:''}
      <path class="line-main" d="${d}" stroke="${color}" stroke-width="${active?3.5:1.8}" opacity="${active?'.9':'.7'}" fill="none" ${active?'':'stroke-dasharray="5 5"'}/>
      ${active?`<path class="flow-dash" d="${d}" stroke="#e6ffff" stroke-width="2.5" fill="none"/>`:''}
      <path d="${d}" stroke="transparent" stroke-width="15" fill="none"/>`;
    const choose=()=>{selected=i;showDetail();};
    g.addEventListener('click',choose);g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose();}});
    edges.appendChild(g);
  }
  const labels=[[-15,31],[13,24],[-15,-22],[15,-14],[14,26]];
  NODES.forEach((n,i)=>{
    const color=n.type==='source'?'#ffbe70':n.type==='sink'?'#45dfdb':'#8db6ff';
    const [dx,dy]=labels[i], anchor=dx<0?'end':'start';
    const g=document.createElementNS(ns,'g');
    g.innerHTML=`<circle cx="${n.x}" cy="${n.y}" r="15" fill="${color}" opacity=".12"/>
      <circle cx="${n.x}" cy="${n.y}" r="9" fill="#102736" stroke="${color}" stroke-width="2"/>
      <circle cx="${n.x}" cy="${n.y}" r="4" fill="${color}"/>
      <text x="${n.x+dx}" y="${n.y+dy}" text-anchor="${anchor}" font-size="15" font-weight="700" fill="#e5f2fa" stroke="#112331" stroke-width="4" paint-order="stroke">${n.name}</text>`;
    $('network-nodes').appendChild(g);
  });
  svg.classList.toggle('paused',!running);
}
function showDetail() {
  if(selected===null) {$('line-detail').textContent='선로를 선택하면 흐름과 손실을 확인할 수 있습니다.';return;}
  const l=lines[selected], f=result.flow[selected], a=NODES[f>=0?l.a:l.b], b=NODES[f>=0?l.b:l.a];
  $('line-detail').textContent=`선로 ${l.id} · ${a.name} → ${b.name} · ${fmt(Math.abs(f))} MW · 손실 ${fmt(result.loss[selected],2)} MW · 가용용량 이용률 ${fmt(result.loading[selected]*100)}%`;
}
function buildTable() {
  $('lines').innerHTML=lines.map((l,i)=>`<tr><td>${NODES[l.a].name} – ${NODES[l.b].name}</td>
    ${[['capacity',0,20000,1],['km',1,2000,1],['r',0,100,.000000001],['x',.000000001,100,.000000001],['congestion',0,100,1]].map(([key,min,max,step])=>
      `<td><input class="${key==='r'||key==='x'?'ratio':''}" aria-label="선로 ${l.id} ${key}" type="number" min="${min}" max="${max}" step="${step}" data-line="${i}" data-key="${key}" value="${l[key]}"></td>`).join('')}
    <td id="f-${i}"></td><td id="l-${i}"></td><td id="c-${i}"></td><td id="u-${i}"></td></tr>`).join('');
  $('lines').querySelectorAll('input').forEach(el=>el.addEventListener('change',()=>{
    const i=Number(el.dataset.line), k=el.dataset.key;
    const v=Math.min(Number(el.max),Math.max(Number(el.min),Number(el.value)||0));
    el.value=v;lines[i][k]=v;
    origins[i][k]='입력';
    if(k==='km') {if(origins[i].r==='보정') origins[i].r='이전 보정';if(origins[i].x==='보정') origins[i].x='이전 보정';}
    if(['r','x','km'].includes(k)) setMixStatus('선로값 수정됨 · 필요하면 다시 보정하세요.');
    calculate();
  }));
}
function setMixStatus(label) {mixLabel=label;$('mix-status').textContent=label;}
const stat=(year,kv)=>TRANSMISSION_STATS.find(r=>r.year===Number(year)&&r.kv===Number(kv));
const detailLabels=[
  ['route',['가공 선로길이','지중 선로길이','수중 선로길이','계'],'m'],
  ['circuit',['가공 회선길이','지중 회선길이','수중 회선길이','계'],'c-m'],
  ['conductor',['가공 전선길이','지중 전선길이','수중 전선길이','계'],'m'],
  ['supports',['철탑','철주','철관주(강관주)','콘크리트주','목관주','기타','계'],'기'],
  ['insulators',['현수애자(볼형)','현수애자(클레비스형)','현수애자(내무형)','볼소켓(일반형)','볼소켓(내무형)','폴리머(일반형)','폴리머(내무형)','기타','계'],'개']
];
function showStats() {
  const year=Number($('stat-year').value), records=TRANSMISSION_STATS.filter(r=>r.year===year).sort((a,b)=>b.kv-a.kv);
  $('stat-rows').innerHTML=records.map(r=>`<tr><td>${r.kv} kV</td>
    ${[...r.route,...[r.circuit[3],r.conductor[3]]].map(v=>`<td>${v==null?'—':fmt(v/1000,3)}</td>`).join('')}
    <td>${r.supports[6]==null?'—':fmt(r.supports[6],0)}</td><td>${r.insulators[8]==null?'—':fmt(r.insulators[8],0)}</td></tr>`).join('');
  const old=$('stat-kv').value;
  $('stat-kv').innerHTML=records.map(r=>`<option value="${r.kv}">${r.kv} kV</option>`).join('');
  $('stat-kv').value=records.some(r=>String(r.kv)===old)?old:String(records[0].kv);
  showStatDetail();
}
function showStatDetail() {
  const r=stat($('stat-year').value,$('stat-kv').value);
  if(!r) return;
  $('stat-detail').innerHTML=`<table class="comparison"><thead><tr><th>항목</th><th>원자료 값</th></tr></thead><tbody>
    ${detailLabels.flatMap(([key,labels,unit])=>labels.map((label,i)=>`<tr><td>${label}</td><td>${r[key][i]==null?'—':fmt(r[key][i],6)+' '+unit}</td></tr>`)).join('')}
    </tbody></table>`;
}
function mixConfig() {
  return {circuits:Math.round(number('mix-circuits',1,30)),overheadR:number('mix-or',0,1),
    overheadX:number('mix-ox',.001,2),cableR:number('mix-cr',0,1),cableX:number('mix-cx',.001,2)};
}
function applyMix(year, config) {
  const record=stat(year,345);
  lines=calibrateLines(lines,record,config);
  origins.forEach(o=>{o.r='보정';o.x='보정';});
  setMixStatus(`${year}년 345 kV 비율 적용 · ${config.circuits}회선 · 가공 ${config.overheadR}/${config.overheadX}, 케이블 ${config.cableR}/${config.cableX} Ω/km`);
}
function initStats() {
  const years=[...new Set(TRANSMISSION_STATS.map(r=>r.year))].sort((a,b)=>b-a);
  $('stat-year').innerHTML=years.map(y=>`<option value="${y}">${y}</option>`).join('');
  showStats();
  $('stat-year').addEventListener('change',showStats);
  $('stat-kv').addEventListener('change',showStatDetail);
  $('apply-mix').addEventListener('click',()=>{
    applyMix(Number($('stat-year').value),mixConfig());buildTable();calculate();
  });
  applyMix(years[0],MIX_DEFAULTS);
}
function calculate() {
  const s=scenario();
  $('o-surplus').textContent=fmt(s.surplus,0)+' MW';
  $('o-congestion').textContent=$('congestion').value+'%';
  $('o-duration').textContent=fmt(s.hours)+' 시간';
  $('o-premium').textContent=fmt(s.premium,0)+' 원/kWh';
  $('premium').disabled=!s.peak;
  try {result=optimize(lines,s);} catch(e) {$('line-detail').textContent=e.message;return;}
  const energy=m=>fmt(m*s.hours,1)+' MWh';
  $('m-curtail').textContent=energy(result.curtailed);
  $('m-delivered').textContent=energy(result.totalDelivered);
  $('m-loss').textContent=energy(result.totalLoss);
  $('m-waste').textContent=energy(result.waste);
  $('m-profit').textContent=money(result.net);
  $('decision').textContent=result.source>1e-6?'우회 공급 선택':'미우회 선택';
  $('economics').innerHTML=[['수요지 가치',result.value],['공급 변동비',result.generation],
    ['선로 운영비',result.transit],['망 사용료',result.tariff],['고정비',result.fixed]].map(([k,v])=>`<div class="econ-item"><span>${k}</span><b>${money(v)}</b></div>`).join('')+
    `<div class="econ-item" style="grid-column:1/-1"><span>권역별 도달량</span><b>${SINKS.map((n,i)=>NODES[n].name+' '+energy(result.delivered[i])).join(' · ')}</b></div>`;
  lines.forEach((l,i)=>{
    $('f-'+i).textContent=fmt(Math.abs(result.flow[i]));
    $('l-'+i).textContent=fmt(result.loss[i],2);
    $('c-'+i).textContent=money(Math.abs(result.flow[i])*l.km/100*s.fee*1000*s.hours);
    const u=result.loading[i]*100;
    $('u-'+i).innerHTML=`<span class="load-bar"><i style="width:${Math.min(100,u)}%;background:${u>85?'#ffbe70':'#45dfdb'}"></i></span>${fmt(u)}%`;
  });
  renderMap();showDetail();
  $('current-lines').innerHTML=lines.map((l,i)=>`<tr><td>${NODES[l.a].name} – ${NODES[l.b].name}</td>
    ${['capacity','km','r','x','congestion'].map(k=>`<td>${l[k]} <small class="origin">${origins[i][k]}</small></td>`).join('')}</tr>`).join('');
  $('current-mix').textContent='마지막 R·X 보정 · '+mixLabel+' · 길이 변경 후에는 다시 보정하세요.';
  $('current-scenario').innerHTML=[
    ['잉여전력',fmt(s.surplus)+' MW','시나리오 가정'],['계산 시간',fmt(s.hours)+' 시간','시나리오 가정'],
    ['혼잡도',$('congestion').value+'% (전체 적용 슬라이더)','시나리오 가정'],
    ['수요 한도',s.demands.map((d,i)=>NODES[SINKS[i]].name+' '+fmt(d)+' MW').join(' · '),'시나리오 가정'],
    ['피크 / 가산', (s.peak?'적용':'미적용')+' · '+fmt(s.premium)+' 원/kWh','시나리오 가정'],
    ['기준 가치',fmt(s.price,2)+' 원/kWh','KPX 2025 육지 SMP'],
    ['공급비 / 운영비',fmt(s.cost,2)+' 원/kWh · '+fmt(s.fee,2)+' 원/kWh·100km','시나리오 가정'],
    ['망 사용료',(s.tariffOn?'적용':'미적용')+' · '+s.tarGen+' / '+s.tarCap+' / '+s.tarOther+' 원/kWh','2025년 요금 사례'],
    ['고정비',money(s.fixed),'시나리오 가정']
  ].map(([name,value,source])=>`<tr><td>${name}</td><td>${value}</td><td>${source} · 현재 입력</td></tr>`).join('');
  $('comparisons').innerHTML=SINKS.map((n,i)=>{
    const single=optimize(lines,{...s,demands:s.demands.map((d,j)=>i===j?d:0)});
    return `<tr><td>${NODES[n].name}</td><td>${fmt(single.totalDelivered*s.hours)}</td>
      <td>${fmt(single.totalLoss*s.hours,2)}</td><td>${money(single.value)}</td>
      <td>${money(single.generation+single.transit+single.tariff+single.fixed)}</td>
      <td style="color:var(--green)">${money(single.net)}</td></tr>`;
  }).join('');
}
function schedule(){clearTimeout(timer);timer=setTimeout(calculate,100);}
['surplus','duration','premium','peak','price','cost','fee','fixed','tar-on','tar-gen','tar-cap','tar-other','d-cap','d-cen','d-yeo'].forEach(id=>{
  $(id).addEventListener('input',schedule);
  if($(id).type==='number') $(id).addEventListener('change',()=>{$(id).value=number(id,Number($(id).min),Number($(id).max));schedule();});
});
$('congestion').addEventListener('input',()=>{
  lines.forEach(l=>l.congestion=Number($('congestion').value));
  origins.forEach(o=>o.congestion='입력');
  $('lines').querySelectorAll('[data-key="congestion"]').forEach(el=>el.value=$('congestion').value);schedule();
});
$('animate').addEventListener('click',()=>{
  running=!running;$('map').classList.toggle('paused',!running);
  $('animate').textContent=running?'Ⅱ 흐름 정지':'▷ 흐름 재생';
  $('animate').setAttribute('aria-pressed',String(running));
});
let original=false;
$('original').addEventListener('click',()=>{
  original=!original;
  if(original && !$('gist-frame').src) $('gist-frame').src='https://yskimpsl.github.io/GIST-test-system/grid_map_reconstructed.html';
  $('map-wrap').hidden=original;$('original-map').hidden=!original;
  $('original').textContent=original?'모의 지도':'원본 지도';
  $('original').setAttribute('aria-pressed',String(original));
  $('animate').disabled=original;
});
$('reset').addEventListener('click',()=>{
  const defaults={surplus:2500,congestion:30,duration:1,premium:30,price:112.73,cost:20,fee:.3,fixed:0,'tar-gen':1.92,'tar-cap':2.44,'tar-other':1.42,'d-cap':1800,'d-cen':650,'d-yeo':700};
  Object.entries(defaults).forEach(([k,v])=>$(k).value=v);$('peak').checked=true;
  $('tar-on').checked=true;
  lines=defaultLines();origins=freshOrigins();selected=null;running=true;$('animate').textContent='Ⅱ 흐름 정지';
  const mixFields={'mix-circuits':6,'mix-or':.0315,'mix-ox':.390,'mix-cr':.04,'mix-cx':.12};
  Object.entries(mixFields).forEach(([k,v])=>$(k).value=v);
  $('stat-year').value=Math.max(...TRANSMISSION_STATS.map(r=>r.year));showStats();
  applyMix(Number($('stat-year').value),MIX_DEFAULTS);
  if(original) $('original').click();
  $('animate').setAttribute('aria-pressed','true');buildTable();calculate();
});
$('export').addEventListener('click',()=>{
  const s=scenario();
  const rows=[['Grid Flow Lab','모의 결과'],['시간(h)',s.hours],['출력제어(MWh)',result.curtailed*s.hours],
    ['도달(MWh)',result.totalDelivered*s.hours],['손실(MWh)',result.totalLoss*s.hours],
    ['폐기(MWh)',result.waste*s.hours],['순편익(원)',result.net],['수요지 가치(원)',result.value],
    ['공급비(원)',result.generation],['운영비(원)',result.transit],['망 사용료(원)',result.tariff],['고정비(원)',result.fixed],[],
    ['선로','용량 MW','길이 km','R pu','X pu','혼잡 %','흐름 MW','손실 MW','이용률 %'],
    ...lines.map((l,i)=>[NODES[l.a].name+'–'+NODES[l.b].name,l.capacity,l.km,l.r,l.x,l.congestion,result.flow[i],result.loss[i],result.loading[i]*100])];
  const csv='\ufeff'+rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='grid-flow-results.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
initStats();buildTable();calculate();
