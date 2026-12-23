// Historical proxies for offline scenarios, in KRW/kWh.
export const VALUE_PRESETS = [
  {id:'night4',label:'심야 4시 · 87.26',value:87.26, note:'2025년 육지 4시 시간대 연평균 SMP'},
  {id:'annual',label:'연평균 · 112.73',value:112.73, note:'2025년 육지 가중평균 SMP'},
  {id:'peak16',label:'16시 · 123.65',value:123.65, note:'2025년 육지 16시 시간대 연평균 SMP'},
  {id:'peak11',label:'11시 · 126.12',value:126.12, note:'2025년 육지 11시 시간대 연평균 SMP'},
  {id:'coalAvoided',label:'회피 유연탄 연료비 · 66.89',value:66.89, note:'2025년 9월 유연탄 연료비를 회피비용 대용으로 사용'},
  {id:'lngAvoided',label:'회피 LNG 연료비 · 120.57',value:120.57, note:'2025년 9월 LNG 연료비를 회피비용 대용으로 사용'},
  {id:'custom',label:'직접 입력',value:null,note:'사용자가 지정한 가치'}
];
export const FUEL_PRESETS = [
  {id:'renewable',label:'태양광·풍력 · 연료비 0',value:0},
  {id:'nuclear',label:'원자력 · 6.40',value:6.40},
  {id:'coal',label:'유연탄 · 66.89',value:66.89},
  {id:'lng',label:'LNG · 120.57',value:120.57},
  {id:'custom',label:'직접 입력',value:null}
];
