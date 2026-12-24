# Grid Flow Lab

## 공개 웹사이트

[전력망 우회 흐름 시뮬레이터 열기](https://grid-flow-lab.xoxo0511.chatgpt.site)

![공개 사이트 QR 코드](grid-flow-lab-qr.svg)

호남권 잉여전력의 대체 공급을 시험계통에서 비교하는 웹 시뮬레이터입니다. 지도에는 선로별 추가 유효전력 조류와 방향을 표시합니다. 실제 계통을 제어하지 않습니다.

## 실행

Python 3, NumPy, Node.js가 필요합니다. 제공된 CSV를 같은 폴더에 둡니다.

```sh
python -m pip install numpy
python prepare-grid.py "CSV폴더경로" grid-model.json
node build-preview.mjs
```

생성한 `preview.html`을 열거나 `python -m http.server 8080`을 실행하고 브라우저에서 `grid-model.json`을 선택하세요. 공개 웹사이트는 `network-data.js`를 미리 불러와 계통 파일 선택 없이 작동합니다. 이 파일에는 제공 시험계통에서 생성한 모선·선로 파라미터가 들어 있으므로 누구나 내려받을 수 있습니다. 원본 CSV는 공개 저장소에 올리지 않습니다.

## 제약과 배분

대한상의 SGI의 2024년 보고서 표 6에서 수도권 융통, 인천 유출, 호남–충청 융통, 부산 유입, 충청 내부, 신서천 화력 유출, 전북 내부, 제주 HVDC 유입의 8개 제약 개소를 확인했습니다. 이력은 현재 운전 상태를 입증하지 않습니다. 제주 HVDC는 운전을 고정해 계산에서 제외합니다.

수도권과 부산만 수요측 유입 제약 이력이 있는 후보로 둡니다. 충청과 강원은 수요측 제약이 확인되지 않아 목적지에서 제외합니다. 다른 지역의 선로를 경유할 수는 있습니다. 후보 체크와 구간별 허용 증가량은 사용자가 정하는 시나리오입니다. 현재 혼잡과 실제 미공급량은 공개 자료만으로 확정할 수 없습니다.

대체 공급 상한은 입력 상한, 지역 부하, 선별 화력의 `max(0, P − Pmin)` 합계 중 최솟값입니다. 부산은 부산광역시 모선만 포함합니다. 제공 자료에서 부산의 선별 화력 감발 여지는 0입니다. 발전기 이름으로 분류하므로 오분류가 가능합니다.

선로 이름과 보고서의 구간을 대조해 방향별 조류 변화를 합산합니다. 이름이 일치하지 않는 선로와 HVDC는 구간 합계에 포함하지 않습니다. 구간 방향과 허용 증가량은 시나리오 가정이며 운영 한계가 아닙니다. 각 선로의 정격과 여유 제한도 적용합니다.

## 계산

```text
ΔFᵢ = Σ PTDFᵢᵣ × 대체 공급량ᵣ
Fᵢ = F₀ᵢ + ΔFᵢ
Δ손실 = Σ Rᵢ × (Fᵢ² − F₀ᵢ²) / 100
투입량 = 대체 공급량 + Δ손실
미활용량 = 입력 잉여전력 − 투입량
순편익 = 공급 가치 − 발전비 − 망 요금 − 추가 거리비 − 고정비
```

100 MVA 기준의 DC 조류 근사입니다. 호남 재생에너지의 정격 여유에 따라 주입을, 대상 지역 화력 감발 여지에 따라 인출을 분배합니다. 실제 전력은 임피던스와 연결에 따라 흐릅니다. 구간 허용 증가량과 선로별 제한 안에서 순편익을 격자 탐색합니다. 전역 최적해는 보장하지 않습니다.

호남 전체 비례와 전남·전북·광주별 투입 분포를 각각 비교합니다. 각 분포는 해당 지역의 정격 여유로 제한합니다. 지역별 실제 출력제어량이 없어 투입 분포는 가정입니다. 선택된 분포와 후보별 순편익은 화면에서 확인할 수 있습니다. 선로를 임의로 전환하거나 모든 발전기의 조합을 탐색하지 않습니다.

제공 시험계통에는 기준 조류가 정격을 넘는 설비가 있습니다. 기본 설정은 이를 더 악화시키지 않아 배분이 0이 될 수 있습니다. 2% 민감도 예시는 기준 초과 설비에 정격의 2%를 추가 허용하는 가정입니다. 실제 안전 한도나 운전 지시로 사용할 수 없습니다. 손실은 사후 보정하며 모선에 재주입하지 않습니다. 전압·무효전력·고장 안정도·기동·램프·직류 제어는 검증하지 않습니다.

## 자료와 한계

- [대한상의 SGI 2024 보고서](https://sgi.korcham.net/Service/PublicData/appl/SgiDetail.asp?nKey=501&pageno=1&searchword=) 표 6의 8개 제약 개소
- [한전 2025 출력제어 설명](https://www.kepco.co.kr/KEPCO_FILE/html/2025_06/story02.html) 수급 불균형과 송전 제약에 따른 제어 구분
- [한국경제 2026 보도](https://www.hankyung.com/article/202610053316i) 수도권 송전망 제약 시간
- [전력거래소 2026년 10월 설명자료](https://kpx.or.kr/boardDownload.es?bid=0042&list_no=78430&seq=1#page=5) 수도권 하계 융통 한계 2024년 13.3 GW, 2025년 14.3 GW, 2026년 17.9 GW. 실시간 한계가 아니며 시험계통의 부분 선로 합계에 직접 적용하지 않습니다.
- [에너지공단 2026년 11월 브리핑](https://www.energy.or.kr/energy_issue/mail_vol305/pdf/issue_408_01_all.pdf) 접속 계획과 출력제어 현황
- [EPSIS 판매량](https://epsis.kpx.or.kr/epsisnew/selectEksaAscAsaChart.do?menuId=060405) · [발전량](https://epsis.kpx.or.kr/epsisnew/selectEkgeGepGbaChart.do?menuId=060104)
- [전력거래소 2025 시장통계](https://new.kpx.or.kr/boardDownload.es?bid=0089&list_no=77105&seq=3#page=49) 공급 가치 대용 SMP
- [연료비 사례](https://kind.krx.co.kr/external/2025/11/24/000522/20251124001355/10002.htm) · [한전 망 요금표](https://cyber.kepco.co.kr/ckepco/front/jsp/CO/H/htmlView/COHAHP00901.jsp)
- [GIST 시험계통](https://psl.gist.ac.kr/prog/bbsArticle/BBSMSTR_000000012527/list.do) · [GIST 논문](https://arxiv.org/abs/2606.12791)

기본 공급 가치는 2025년 육지 16시 평균 SMP 123.65원/kWh의 대용값입니다. 지역별 실시간 가격이나 확정 수익은 아닙니다. 발전비와 망 요금은 화면에서 조절합니다. 망 요금은 계약에 따라 다르며 사회적 비용 분석에서는 이전지출일 수 있습니다. 상세 식과 값의 구분은 화면 상단 **설명·근거**에 있습니다.

## 검사

```sh
node --test
```

## GitHub Pages

`.github/workflows/pages.yml`은 `grid-flow-lab` 브랜치에 변경이 올라오면 시뮬레이터 정적 파일을 Pages로 배포합니다. 저장소 설정에서 Pages 배포 출처를 GitHub Actions로 한 번 설정해야 할 수 있습니다.
