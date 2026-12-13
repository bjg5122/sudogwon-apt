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
| 지역 | 시/군/구·읍/면/동·시/도 전체를 여러 개 동시에 선택(서울·경기·인천 혼합 가능, 이름 검색, 칩으로 해제), 단지명 검색. URL 예: `?regions=서울특별시\|강남구,경기도\|성남시 분당구` |
| 평형 (가격 기준) | 전용 ㎡ 범위(59㎡대·84㎡대 등 프리셋). 아래 "대표 평형" 참고 |
| 실거래가 | 최근 3/6/12/24개월, 기준(대표 평형 최근 5건 중위가·기간 평균), 억 단위 범위 |
| 호가 | 대표 평형 매물 호가 억 단위 범위(해당 가격대 매물이 있는 단지), 최근 실거래 대비 괴리(실거래 이하 / +5% 이내 / +10% 이상) |
| 세대수 / 준공연도 | 범위 + 프리셋 |
| 지하철역 거리 | 가장 가까운 역까지 직선거리(m) |

**대표 평형**: 단지마다 평형(전용면적 정수부, 예: 84.97㎡ → 84㎡) 하나를 골라 카드·지도 가격, 정렬, 실거래가·호가·괴리 필터를 모두 그 평형으로 계산합니다.
평형 조건이 있으면 그 범위 안에서, 없으면 전체 평형 중에서 전용 84㎡에 가장 가까운 평형(기간 내 거래가 있는 평형 우선)을 쓰고, 카드에 `84㎡ 기준` 으로 표시합니다.
다른 평형의 시세는 카드의 `다른 평형` 줄과 비교 화면에 나옵니다.

**갈아타기 예산**: 필터 패널 맨 위에서 매도 예상가 − 기존 대출 + 현금 + 신규 대출(LTV·DSR·수도권 규제지역 한도, 또는 직접 입력) − 부대비용(취득세·지방교육세, 매도·매수 중개보수, 이사비)으로
매수 가능 예산을 추정합니다(`src/lib/budget.ts`). `이 예산으로 찾기` 는 실거래가 상한으로, `호가 기준` 은 호가 상한으로 적용하고, 카드·지도·비교 화면에 예산 대비 여유·초과 금액이 표시됩니다.
예산 입력, 관심단지(☆), 비교 목록(최대 3개)은 브라우저 localStorage에 저장됩니다. `☆ 관심` 버튼은 저장한 단지만 평형·기간 기준으로 보여줍니다.

필터 상태는 URL 쿼리에 저장되므로 북마크로 다시 열 수 있습니다. 항목마다 `초기화` 버튼(또는 상단의 적용된 필터 칩 ×)으로 그 조건만 해제할 수 있고, `전체 초기화` 는 정렬만 남기고 모든 조건을 지웁니다. 해제된 조건은 URL에서도 빠지고 결과를 제한하지 않습니다. 목록 항목의 `상세 ›` 에서 면적별 시세, 거래가 추이, 실거래 내역을 봅니다.

## 실제 데이터 적재

1. [공공데이터포털](https://www.data.go.kr)에서 다음 API를 **활용신청** (개발계정은 보통 자동승인, 일일 트래픽 제한 있음)
   - 국토교통부_아파트 매매 실거래가 자료 (`RTMSDataSvcAptTrade`)
   - 국토교통부_공동주택 단지 목록제공 서비스 (`AptListService4`)
   - 국토교통부_공동주택 기본 정보제공 서비스 (`AptBasisInfoServiceV5`)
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
- 괴리 = 최저 호가 ÷ 같은 평형 최근 실거래 중위가 − 1. 목록에서는 대표 평형 값, 상세에서는 평형별 값(최근 3건 평균 기준)을 보여줍니다.

## 대화로 찾기

탐색 화면 오른쪽 아래 `대화로 찾기`에서 조건을 말로 적으면 대화 모델이 검색 조건으로 바꿔 목록·지도에 적용합니다.
`그중에 역세권만`처럼 이어서 좁힐 수 있고, `비교해줘`라고 하면 상위 단지를 비교 페이지로 보냅니다.
모델이 준 지역·숫자는 서버에서 실제 데이터의 지역명과 필터 허용 범위로 다시 검증합니다(`src/lib/agent.ts`).

- 제미나이: `GEMINI_API_KEY` 를 넣으면 먼저 사용합니다. 무료 키는 [Google AI Studio](https://aistudio.google.com/apikey)에서 발급.
- 로컬: 키가 없거나 제미나이 호출이 실패하면 [Ollama](https://ollama.com)로 넘어갑니다.

```bash
ollama serve &            # 기본 http://127.0.0.1:11434
ollama pull qwen2.5:7b    # 약 4.7GB. 그래픽 가속 없는 인텔 맥에서는 답변에 20~50초
```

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
| `GEMINI_API_KEY`, `GEMINI_MODEL` | 선택 | 대화로 찾기 — 제미나이 (기본 `gemini-3.5-flash-lite`) |
| `OLLAMA_HOST_URL`, `OLLAMA_MODEL` | 선택 | 대화로 찾기 — 로컬 올라마 (기본 `http://127.0.0.1:11434`, `qwen2.5:7b`) |
| `AGENT_PROVIDER` | 선택 | `ollama` 면 로컬 모델을 먼저 사용 |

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
- 평형 표기는 전용률 75%를 가정한 공급면적 기준 대략값입니다.
- 예산 계산은 단순화한 추정치입니다(1주택·전용 85㎡ 이하 취득세, 중개보수 상한 요율, 양도세 비과세 가정, 2025.10 기준 규제지역 대출 한도).
- 2026년 행정구역 개편(예: 화성시 구 신설)으로 LAWD 코드가 바뀐 곳은 `src/data/lawd-codes.ts` 를 갱신해야 합니다.
