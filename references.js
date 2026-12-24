import {sources,scenarios,benchmarks} from './reference-data.js';
import {example} from './model.js';

const $=id=>document.getElementById(id);
const fmt=(n,d=4)=>Number(n).toLocaleString('ko-KR',{maximumFractionDigits:d});
const types={A:'태양광',B:'석탄',C:'원전',D:'가스',E:'풍력'};
const explanations={
  A:'[S1] 태양광 설비 × 축소율 × 가용률, 변동비 0',
  B:'[S1] 석탄 설비 × 축소율 × 가용률, 발전비 101.11',
  C:'[S1] 원전 설비 × 축소율 × 가용률, 발전비 6.37',
  D:'[S1] LNG 설비 × 축소율 × 가용률, 발전비 180.01',
  E:'[S1] 풍력 설비 × 축소율 × 가용률, 변동비 0',
  F:'가상 중계 모선',
  G:'[S1] 수도권 비중, [S7] 가정·상업 평균',
  H:'나머지 수요의 55% 가정, [S7] 제조업',
  I:'나머지 수요의 45% 가정, [S7] 상업·공공'
};
const b=benchmarks;
const rows=[
  ['태양광 설비',b.installedMW.solar+' MW','actual','[S1] 연구 입력 설비용량 × 2% × 가용률'],
  ['풍력 설비',b.installedMW.wind+' MW','actual','[S1] 연구 입력 설비용량 × 2% × 가용률'],
  ['원전 설비',b.installedMW.nuclear+' MW','actual','[S1] 연구 입력 설비용량 × 2% × 가용률'],
  ['석탄 설비',b.installedMW.coal+' MW','actual','[S1] 연구 입력 설비용량 × 2% × 가용률'],
  ['LNG 설비',b.installedMW.gas+' MW','actual','[S1] 연구 입력 설비용량 × 2% × 가용률'],
  ['발전비','태양광·풍력 0 / 원전 6.37 / 석탄 101.11 / LNG 180.01 원/kWh','actual','[S1] 표 3의 평균 발전비. 가상 선형 변동비로 사용'],
  ['연간 수요',b.annualDemandTWh+' TWh','actual','[S1] 표 6의 219.9 + 349.5 TWh'],
  ['수도권형 수요 비중','38.6%','actual','[S1] 표 6의 수도권 비중'],
  ['공급지장비용','제조 1,673 / 가정 3,564 / 상업·공공 5,045 원/kWh','actual','[S7] 연구 보도값. 도시 가치는 가정과 상업의 단순 평균'],
  ['345 kV R / X',b.rOhmKm+' / '+b.xOhmKm+' Ω/km','actual','[S3] 60 Hz 대표값. [S2] 저항 범위와 비교'],
  ['가공선 단가',b.overheadCost+' 억 원/km','estimate','[S4] 사례 단가를 가상 경로에 적용'],
  ['분석 할인율·기간','4.5% / 30년','estimate','[S6] 공공사업 분석 기준을 차용'],
  ['연 유지비율','1%','estimate','[S5] 노르웨이 가공선 예시를 차용'],
  ['축소율·피크 배율','2% / 1.5배','assumption','전국 규모를 가상 계통에 배분'],
  ['비수도권 수요 분할','산업 55% / 상업 45%','assumption','가상 수요 구성'],
  ['전압·역률','345 kV / 0.95','assumption','가상 가공선 및 유효전력 환산'],
  ['선로 거리·전류','선로별 50~145 km / 0.8~1.6 kA','assumption','가상 경로와 운전 한도. [S9] 정격 사례는 규모 참고'],
  ['가용률·수요 배율·시간','시나리오별 상이','assumption','아래 시나리오에 적용한 가상 상태']
];
$('benchmarks').innerHTML=rows.map(([name,value,type,note])=>'<tr><td>'+name+'</td><td>'+value+'</td><td><span class="tag '+type+'">'+
  ({actual:'공개 수치',estimate:'근거 기반 추정',assumption:'가정'}[type])+'</span></td><td>'+note+'</td></tr>').join('');
function render(){
  const kind=$('ref-scenario').value,s=scenarios[kind],g=example(kind);
  $('scenario-description').innerHTML='<p class="muted">수요 배율 '+s.demand+' · 연간 적용 시간 '+fmt(s.hours,0)+' h · 가용률 '+
    Object.entries(s.availability).map(([k,v])=>({solar:'태양광',wind:'풍력',nuclear:'원전',coal:'석탄',gas:'가스'}[k])+' '+fmt(v*100,0)+'%').join(' / ')+
    (s.outages.length?' · 중지 선로 '+s.outages.join(', '):'')+'</p>';
  $('ref-nodes').innerHTML=g.nodes.map(n=>'<tr><td>'+n.name+'</td><td>'+fmt(n.generation,0)+'</td><td>'+fmt(n.cost,2)+'</td><td>'+fmt(n.demand,0)+'</td><td>'+fmt(n.value,0)+'</td><td>'+explanations[n.id]+'</td></tr>').join('');
  $('ref-lines').innerHTML=g.lines.map(l=>{
    const p=l.spec;
    return '<tr><td>'+l.id+' · '+l.from+' ↔ '+l.to+'</td><td>'+p.lengthKm+'</td><td>'+p.currentKA+'</td><td>'+fmt(l.capacity,0)+'</td><td>'+fmt(l.reactance,6)+'</td><td>'+fmt(l.resistance,6)+'</td><td>'+fmt(p.lengthKm*p.costPerKm,0)+'</td><td>'+(l.planned?'후보':l.enabled?'기존':'고장 가정')+'</td></tr>';
  }).join('');
}
const query=new URLSearchParams(location.search).get('scenario');
if(Object.hasOwn(scenarios,query))$('ref-scenario').value=query;
$('ref-scenario').onchange=render;
$('source-list').innerHTML=sources.map(s=>'<li><b>['+s.id+'] <a href="'+s.url+'" target="_blank" rel="noopener noreferrer">'+s.title+'</a></b><p>'+s.note+'</p></li>').join('');
render();
