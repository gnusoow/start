// Public research benchmarks and explicitly hypothetical scenario inputs.
export const sources = [
  {id:'S1',title:'Kwag et al., South Korean electricity market study, 2025',url:'https://www.mdpi.com/2076-3417/15/2/716',note:'표 3 발전원별 모형 비용·설비용량, 표 6 수도권/비수도권 수요. 논문 모형 입력값입니다.'},
  {id:'S2',title:'미국 에너지부, 전력망 고위험 저빈도 사건 보고서',url:'https://www.energy.gov/sites/prod/files/High-Impact%20Low-Frequency%20Event%20Risk%20to%20the%20North%20American%20Bulk%20Power%20System%20-%202010.pdf#page=70',note:'345 kV 선로 저항 범위 약 0.012~0.04 Ω/km. 국내 실측값은 아닙니다.'},
  {id:'S3',title:'Habib, KTH 석사논문, 가공선로 전기적 특성 표 3-2, 2016',url:'https://www.diva-portal.org/smash/get/diva2%3A1209651/FULLTEXT01.pdf',note:'60 Hz 345 kV 예시 R=0.037, X=0.367 Ω/km/상. 선로 구성에 따라 달라집니다.'},
  {id:'S4',title:'국회입법조사처, 전기사업법 입법영향분석, 2024',url:'https://www.nars.go.kr/fileDownload2.do?doc_id=1P7SYtrVjRI&fileName=%28NARS+%EC%9E%85%EB%B2%95%EC%98%81%ED%96%A5%EB%B6%84%EC%84%9D+%EA%B8%B0%ED%9A%8D%EB%B3%B4%EA%B3%A0%EC%84%9C+10%ED%98%B8_240912%29%EC%A0%84%EA%B8%B0%EC%82%AC%EC%97%85%EB%B2%95+%EC%9D%BC%EB%B6%80%EA%B0%9C%EC%A0%95%EB%B2%95%EB%A5%A0%EC%95%88+%EC%9E%85%EB%B2%95%EC%98%81%ED%96%A5%EB%B6%84%EC%84%9D.pdf#page=15',note:'345 kV 가공선 약 32억 원/km, 터널 지중화 약 382억 원/km 사례. 원자료 재인용이며 물가 보정은 하지 않았습니다.'},
  {id:'S5',title:'OECD, 기반시설 자산관리 지침 표 4.7',url:'https://www.oecd.org/en/publications/efficient-and-sustainable-infrastructure-in-egypt_d6e57f17-en/full-report/guidelines-asset-management_10e667ed.html',note:'노르웨이 신설 가공선 연 유지비 1% 예시. 한국 실측 유지비는 아닙니다.'},
  {id:'S6',title:'국가법령정보센터, 예비타당성조사 수행 총괄지침',url:'https://www.law.go.kr/admRulInfoP.do?admRulSeq=2100000280172',note:'사회적 할인율 4.5%, 대규모 사업 운영기간 30년을 참고했습니다. 송전설비 수명 확정값은 아닙니다.'},
  {id:'S7',title:'국내 공급지장비용 연구 보도, 서울경제TV',url:'https://sentv.co.kr/article/view/sentv202608300028',note:'에너지경제연구원 2022~2024 연구를 인용한 2차 자료입니다. 제조 1,673, 가정 3,564, 상업·공공 5,045원/kWh.'},
  {id:'S8',title:'KPX, 연도별 계통한계가격',url:'https://www.kpx.or.kr/smpYearly.es?device=pc&mid=a10404080400',note:'육지 SMP 2024년 128.33원/kWh, 2025년 112.73원/kWh. 공급지장비용과 다른 시장가격입니다.'},
  {id:'S9',title:'미국 에너지부, NECEC 송전선 설계 신청 자료',url:'https://www.energy.gov/oe/articles/2017-7-26-presidential-permit-application#page=38',note:'345 kV AC 선로 정격 사례 약 1,970 MVA. 모델의 개별 전류 정격은 가정입니다.'}
];

export const benchmarks = {
  generationCost:{solar:0,wind:0,nuclear:6.37,coal:101.11,gas:180.01},
  installedMW:{solar:26652,wind:2214,nuclear:25782,coal:37934,gas:49061},
  sectorVoll:{industry:1673,household:3564,commercial:5045},
  capitalDemandShare:.386, annualDemandTWh:569.4,
  rOhmKm:.037,xOhmKm:.367,overheadCost:32,voltageKV:345,
  scale:.02,peakFactor:1.5
};

export const scenarios = {
  bottleneck:{label:'여름 피크',demand:1,availability:{solar:.75,wind:.35,nuclear:.90,coal:.85,gas:.90},outages:[],hours:100},
  'renewable-surplus':{label:'낮 재생 과잉',demand:.70,availability:{solar:.95,wind:.60,nuclear:.90,coal:.85,gas:.90},outages:[],hours:500},
  islands:{label:'핵심 선로 고장',demand:1,availability:{solar:.75,wind:.35,nuclear:.90,coal:.85,gas:.90},outages:['L5'],hours:100},
  'low-demand':{label:'저수요 야간',demand:.65,availability:{solar:0,wind:.45,nuclear:.90,coal:.85,gas:.90},outages:[],hours:1500}
};

export function lineFromSpec(spec) {
  const zBase=spec.voltageKV**2/100;
  return {
    capacity:Math.round(Math.sqrt(3)*spec.voltageKV*spec.currentKA*spec.powerFactor),
    reactance:spec.xOhmKm*spec.lengthKm/zBase,
    resistance:spec.rOhmKm*spec.lengthKm/zBase,
    capital:Math.round(spec.lengthKm*spec.costPerKm*100)/100
  };
}

export function researchExample(kind='bottleneck') {
  const s=scenarios[kind]??scenarios.bottleneck,b=benchmarks;
  const make=(id,name,x,y,type,demand=0,value=0)=>({id,name,x,y,
    generation:type?Math.round(b.installedMW[type]*b.scale*s.availability[type]):0,
    cost:type?b.generationCost[type]:0,demand,value});
  // Scale annual energy to a 2% study area, convert TWh to average MW,
  // then apply an assumed peak-to-average ratio.
  const demand=Math.round(b.annualDemandTWh*1e6/8760*b.scale*b.peakFactor*s.demand);
  const capital=Math.round(demand*b.capitalDemandShare);
  const industry=Math.round((demand-capital)*.55);
  const nodes=[
    make('A','태양광 집합',100,155,'solar'),
    make('B','석탄 집합',110,385,'coal'),
    make('C','원전 집합',335,475,'nuclear'),
    make('D','가스 집합',770,475,'gas'),
    make('E','풍력 집합',330,80,'wind'),
    make('F','중앙 분기',430,270,null),
    make('G','도시 수요',815,90,null,capital,Math.round((b.sectorVoll.household+b.sectorVoll.commercial)/2)),
    make('H','산업 수요',660,280,null,industry,b.sectorVoll.industry),
    make('I','상업 수요',910,300,null,demand-capital-industry,b.sectorVoll.commercial)
  ];
  // Distance and current limits are hypothetical corridor design choices.
  const rows=[
    ['L1','A','F',85,1.2],['L2','B','F',110,1.6],['L3','C','F',120,1.2],
    ['L4','E','F',65,.8],['L5','F','G',145,.8],['L6','F','H',90,1.2],
    ['L7','H','I',55,.8],['L8','G','I',50,.8],['L9','D','H',75,1.2],
    ['L10','D','I',60,.8],['L11','F','G',100,1.6,true],
    ['L12','C','H',105,1.2,true],['L13','E','G',120,1.2,true]
  ];
  const lines=rows.map(([id,from,to,lengthKm,currentKA,planned=false])=>{
    const spec={lengthKm,currentKA,voltageKV:b.voltageKV,powerFactor:.95,
      rOhmKm:b.rOhmKm,xOhmKm:b.xOhmKm,costPerKm:b.overheadCost};
    const derived=lineFromSpec(spec);
    return {id,from,to,...derived,capital:planned?derived.capital:0,planned,
      enabled:!planned&&!s.outages.includes(id),spec};
  });
  return {version:1,scenario:kind,nodes,lines,settings:{hours:s.hours,years:30,discount:4.5,maintenance:1}};
}
