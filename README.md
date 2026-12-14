# 수도권 아파트 단지 탐색

서울·인천·경기 아파트 단지를 조건으로 걸러 **목록 + 지도**로 보는 개인용 웹앱입니다.
국토교통부 아파트 매매 실거래가 API와 K-apt 공동주택 단지정보 API를 단지 단위로 모아 SQLite에 저장합니다.
API 키가 없어도 동봉된 샘플 데이터(109개 단지, 약 1,900건 거래)로 바로 실행됩니다.

![screenshot](docs/screenshot.png)

## 빠른 시작

```bash
npm install
npm run dev            # http://localhost:3000
```

처음 요청 시 `data/app.db` 가 없으면 샘플 데이터로 자동 생성됩니다. 직접 다시 만들려면 `npm run ingest -- --sample`.

운영 모드: `npm run build && npm run start`

## 필터

| 항목 | 설명 |
| --- | --- |
| 지역 | 시/도 → 시/군/구 → 읍/면/동, 단지명 검색 |
| 실거래가 | 최근 3/6/12/24개월, 기준(최근 거래가·기간 평균), 억 단위 범위 |
| 호가 | 매매 매물 호가 억 단위 범위(해당 가격대 매물이 있는 단지), 최근 실거래 대비 괴리(실거래 이하 / +5% 이내 / +10% 이상) |
| 평형/전용면적 | 전용 ㎡ 범위(평형 프리셋). 면적 조건을 주면 해당 면적 거래만으로 가격을 집계 |
| 세대수 / 준공연도 | 범위 + 프리셋 |
| 지하철역 거리 | 가장 가까운 역까지 직선거리(m) |

필터 상태는 URL 쿼리에 저장되므로 북마크로 다시 열 수 있습니다. 항목마다 `초기화` 버튼(또는 상단의 적용된 필터 칩 ×)으로 그 조건만 해제할 수 있고, `전체 초기화` 는 정렬만 남기고 모든 조건을 지웁니다. 해제된 조건은 URL에서도 빠지고 결과를 제한하지 않습니다. 목록 항목의 `상세 ›` 에서 면적별 시세, 거래가 추이, 실거래 내역을 봅니다.

## 실제 데이터 적재

1. [공공데이터포털](https://www.data.go.kr)에서 다음 API를 **활용신청** (개발계정은 보통 자동승인, 일일 트래픽 제한 있음)
   - [국토교통부_아파트 매매 실거래가 자료](https://www.data.go.kr/data/15126469/openapi.do) (`RTMSDataSvcAptTrade`)
   - [국토교통부_공동주택 단지 목록제공 서비스](https://www.data.go.kr/data/15057332/openapi.do) (`AptListService4`)
   - [국토교통부_공동주택 기본 정보제공 서비스](https://www.data.go.kr/data/15058453/openapi.do) (`AptBasisInfoServiceV5`)

   이전 버전(`AptListService3`, `AptBasisInfoServiceV4`)은 폐기되어 `NO_OPENAPI_SERVICE_ERROR` 를 반환합니다.
   마이페이지 활용신청 목록에서 새 버전이 승인되어 있는지 확인하세요.
2. [카카오 디벨로퍼스](https://developers.kakao.com)에서 앱 생성 후 **REST API 키** 발급 (주소 → 좌표 변환)
3. `.env.example` 을 `.env` 로 복사해 키 입력 후 실행

```bash
cp .env.example .env    # 키 입력
set -a && source .env && set +a
npm run ingest -- --regions=11680,11650 --months=6   # 강남·서초 6개월만 먼저 시험
npm run ingest                                         # 수도권 전체, 최근 12개월
```

적재 과정: 시군구별로 K-apt 단지 목록·기본정보(세대수, 동수, 사용승인일, 주소)와 월별 실거래를 받아
법정동 + 정규화한 단지명으로 매칭하고, 매칭되지 않은 거래는 거래 정보만으로 단지를 만듭니다.
카카오 지오코딩으로 좌표를 구한 뒤 `src/data/stations.ts` 의 역 목록에서 최근접 역과 거리를 계산합니다.
API 응답(K-apt 기본정보, 좌표)은 `data/cache/` 에 캐시되어 재실행 시 호출 수가 줄어듭니다.

> 수도권 전체를 한 번에 받으면 시군구 약 80개 × 12개월 + 단지 수천 개의 기본정보 호출이 필요합니다.
> 개발계정 일일 한도를 넘으면 `--regions` 로 나눠서 실행하세요.

## 호가(매물 가격) 데이터

호가는 공식 공개 API가 없어 `listings` 테이블에 어댑터로 넣습니다. 샘플 모드에서는 단지별 평형마다 결정적인 샘플 호가가 함께 생성됩니다
(기존 샘플 DB는 처음 열 때 자동으로 채워짐). 포털(네이버 부동산 등) 화면 스크래핑은 약관 위반 소지가 있어 지원하지 않습니다.

```bash
npm run ingest:listings -- --sample                                   # 샘플 호가 다시 생성
npm run ingest:listings -- --csv=scripts/listings.example.csv         # CSV 적재 (source=csv)
npm run ingest:listings -- --csv=broker.csv --source=csv:broker-a      # 원천별 스냅샷 교체
```

- CSV 열: `area`(전용㎡), `asking_price`(만원 또는 `12억 5,000`) 필수. 단지는 `complex_key`(source_key) → `kapt_code` → `complex_name`+`sigungu`(+`dong`) 순으로 매칭하고, 매칭 실패 건은 출력됩니다. 선택 열: `floor`, `listed_date`, `listing_id`.
- 같은 `source` 의 호가는 실행할 때마다 통째로 교체됩니다(스냅샷). `npm run ingest` 로 단지를 다시 적재하면 호가도 지워지므로 그 뒤에 다시 실행하세요.
- 다른 원천은 `src/lib/ingest/listings.ts` 의 `ListingAdapter`(`source`, `load()`)를 구현해 `scripts/ingest-listings.ts` 에 연결합니다.
- 괴리 = 평형별 최저 호가 ÷ 같은 평형 최근 실거래 3건 평균 − 1. 목록에서는 평형별 값을 평균합니다.

## 환경변수

| 이름 | 필수 | 용도 |
| --- | --- | --- |
| `DATA_GO_KR_SERVICE_KEY` | 실데이터 시 | data.go.kr 일반 인증키 (디코딩/인코딩 키 모두 가능) |
| `KAKAO_REST_API_KEY` | 실데이터 시 권장 | 주소 → 좌표. 없으면 단지가 지도·역 거리 필터에서 빠짐 |
| `INGEST_REGIONS`, `INGEST_MONTHS` | 선택 | 수집 범위 |
| `STATIONS_CSV` | 선택 | 역 좌표 CSV 교체 |
| `LISTINGS_CSV` | 선택 | `ingest:listings` 기본 CSV 경로 |
| `SQLITE_PATH` | 선택 | DB 경로 (기본 `data/app.db`) |
| `NEXT_PUBLIC_MAP_TILE_URL` | 선택 | 지도 타일 교체 (기본 OpenStreetMap, 키 불필요) |

## 구조

```
scripts/ingest.ts            적재 CLI (샘플 / API)
src/lib/ingest/api.ts        실거래가 + K-apt 수집·매칭·지오코딩
src/lib/ingest/datagokr.ts   data.go.kr 호출 (XML/JSON, 페이지네이션, 재시도)
src/lib/ingest/sample.ts     샘플 거래·호가 생성기 (결정적)
src/lib/ingest/listings.ts   호가 어댑터 (CSV·샘플), 단지 매칭
scripts/ingest-listings.ts   호가 적재 CLI
src/lib/db.ts                SQLite 스키마·저장·최근접 역 계산
src/lib/query.ts             필터 → 단지별 집계 SQL
src/app/api/*                /api/complexes, /api/complexes/[id], /api/regions
src/components/*             필터 패널, 목록, Leaflet 지도, 상세 패널
src/data/                    수도권 LAWD 코드, 역 좌표, 샘플 단지
```

## 참고 / 한계

- 샘플 데이터의 단지명·세대수·준공연도는 실제 단지를 참고했지만 좌표와 가격은 데모용 근사치입니다.
- 역 좌표는 주요 역 위주의 근사치이며, 전체 역이 필요하면 `STATIONS_CSV` 로 교체하세요. 거리는 직선거리입니다.
- 평형 표기는 전용면적 기준 환산(㎡ ÷ 3.3058)이며 공급면적 평형과 다릅니다.
- 2026년 행정구역 개편(예: 화성시 구 신설)으로 LAWD 코드가 바뀐 곳은 `src/data/lawd-codes.ts` 를 갱신해야 합니다.
