import type { AreaType, ComplexRow, SortKey } from "@/lib/query";
import { legacyRegion, serializeRegions } from "@/lib/regions";

export type { AreaType, ComplexRow, SortKey };

export type Region = { sido: string; sigungu: string; dong: string; count: number };

export type FilterState = {
  regions: string; // serializeRegions() 형식, 예: "서울특별시|강남구,경기도|성남시 분당구"
  q: string;
  months: string;
  priceBasis: "recent" | "avg";
  priceMin: string; // 억
  priceMax: string; // 억
  areaMin: string; // ㎡
  areaMax: string;
  askMin: string; // 억
  askMax: string; // 억
  gapMin: string; // %
  gapMax: string; // %
  householdsMin: string;
  householdsMax: string;
  yearMin: string;
  yearMax: string;
  stationMax: string; // m
  sort: SortKey;
};

export const DEFAULT_FILTERS: FilterState = {
  regions: "",
  q: "",
  months: "12",
  priceBasis: "recent",
  priceMin: "",
  priceMax: "",
  areaMin: "",
  areaMax: "",
  askMin: "",
  askMax: "",
  gapMin: "",
  gapMax: "",
  householdsMin: "",
  householdsMax: "",
  yearMin: "",
  yearMax: "",
  stationMax: "",
  sort: "price_desc",
};

export type FilterGroup = { id: string; label: string; keys: (keyof FilterState)[] };

/** 필터 패널의 그룹 단위. 그룹별 초기화와 "전체 초기화"(정렬은 유지)가 이 목록을 기준으로 동작합니다. */
export const FILTER_GROUPS: FilterGroup[] = [
  { id: "region", label: "지역", keys: ["regions", "q"] },
  { id: "area", label: "평형", keys: ["areaMin", "areaMax"] },
  { id: "trade", label: "실거래가", keys: ["months", "priceBasis", "priceMin", "priceMax"] },
  { id: "ask", label: "호가", keys: ["askMin", "askMax"] },
  { id: "gap", label: "실거래 대비 괴리", keys: ["gapMin", "gapMax"] },
  { id: "households", label: "세대수", keys: ["householdsMin", "householdsMax"] },
  { id: "year", label: "준공연도", keys: ["yearMin", "yearMax"] },
  { id: "station", label: "역 거리", keys: ["stationMax"] },
];

export function groupActive(f: FilterState, g: FilterGroup) {
  return g.keys.some((k) => f[k] !== DEFAULT_FILTERS[k]);
}

export function groupReset(g: FilterGroup): Partial<FilterState> {
  return Object.fromEntries(g.keys.map((k) => [k, DEFAULT_FILTERS[k]]));
}

export function resetAllFilters(f: FilterState): FilterState {
  return { ...DEFAULT_FILTERS, sort: f.sort };
}

const EOK_KEYS = new Set(["priceMin", "priceMax", "askMin", "askMax"]);
const NUMERIC_KEYS = new Set([
  ...EOK_KEYS,
  "areaMin",
  "areaMax",
  "gapMin",
  "gapMax",
  "householdsMin",
  "householdsMax",
  "yearMin",
  "yearMax",
  "stationMax",
]);
const SIGNED_KEYS = new Set(["gapMin", "gapMax"]);
export const SORT_KEYS: SortKey[] = [
  "price_desc",
  "price_asc",
  "ppp_desc",
  "ask_asc",
  "ask_desc",
  "gap_asc",
  "households_desc",
  "year_desc",
  "station_asc",
  "trades_desc",
];

/** URL 값 하나를 화면 상태 값으로. 숫자가 아니거나 허용 범위를 벗어나면 null(기본값 사용). */
function sanitizeParam(key: string, v: string): string | null {
  if (NUMERIC_KEYS.has(key)) {
    if (v.trim() === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || (n < 0 && !SIGNED_KEYS.has(key))) return null;
    return EOK_KEYS.has(key) ? String(n / 10000) : String(n);
  }
  if (key === "months") return /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 60 ? v : null;
  if (key === "priceBasis") return v === "avg" || v === "recent" ? v : v === "latest" ? "recent" : null;
  if (key === "sort") return (SORT_KEYS as string[]).includes(v) ? v : null;
  return v;
}

export function filtersFromParams(sp: Record<string, string | string[] | undefined>): FilterState {
  const out = { ...DEFAULT_FILTERS } as Record<string, string>;
  for (const key of Object.keys(DEFAULT_FILTERS)) {
    const v = sp[key];
    if (typeof v !== "string") continue;
    const clean = sanitizeParam(key, v);
    if (clean != null) out[key] = clean;
  }
  if (typeof sp.regions !== "string" && typeof sp.sido === "string") {
    const str = (v: unknown) => (typeof v === "string" ? v : undefined);
    out.regions = serializeRegions(legacyRegion(sp.sido, str(sp.sigungu), str(sp.dong)));
  }
  return out as FilterState;
}

export type FilterIssue = {
  group: string;
  key: keyof FilterState;
  message: string;
  fix?: Partial<FilterState>;
  fixLabel?: string;
};

const RANGE_PAIRS: [keyof FilterState, keyof FilterState, string][] = [
  ["priceMin", "priceMax", "trade"],
  ["askMin", "askMax", "ask"],
  ["gapMin", "gapMax", "gap"],
  ["areaMin", "areaMax", "area"],
  ["householdsMin", "householdsMax", "households"],
  ["yearMin", "yearMax", "year"],
];
const KEY_GROUP: Partial<Record<keyof FilterState, string>> = Object.fromEntries(
  FILTER_GROUPS.flatMap((g) => g.keys.map((k) => [k, g.id])),
);

const trimNum = (n: number) => String(Math.round(n * 100) / 100);

/** 결과를 0건으로 만들기 쉬운 입력 실수(단위·자릿수·최소>최대)를 찾아 고치는 방법과 함께 돌려줍니다. */
export function filterIssues(f: FilterState): FilterIssue[] {
  const issues: FilterIssue[] = [];
  const n = (k: keyof FilterState) => (f[k] === "" ? null : Number(f[k]));
  for (const key of NUMERIC_KEYS as Set<keyof FilterState>) {
    const v = n(key);
    if (v == null || !Number.isFinite(v)) continue;
    const group = KEY_GROUP[key]!;
    if (v < 0 && !SIGNED_KEYS.has(key)) {
      issues.push({ group, key, message: "0 이상의 값을 입력하세요.", fix: { [key]: "" }, fixLabel: "지우기" });
    } else if (EOK_KEYS.has(key) && v >= 1000) {
      issues.push({
        group,
        key,
        message: `억 단위로 입력합니다. ${v.toLocaleString("ko-KR")}억은 만원 단위로 입력한 값 같습니다.`,
        fix: { [key]: trimNum(v / 10000) },
        fixLabel: `${trimNum(v / 10000)}억으로 바꾸기`,
      });
    } else if ((key === "yearMin" || key === "yearMax") && v > 0 && v < 100) {
      const full = v <= (new Date().getFullYear() % 100) ? 2000 + v : 1900 + v;
      issues.push({ group, key, message: "연도는 4자리로 입력합니다.", fix: { [key]: String(full) }, fixLabel: `${full}년으로 바꾸기` });
    } else if (key === "stationMax" && v > 0 && v <= 10) {
      issues.push({
        group,
        key,
        message: `m 단위로 입력합니다. ${v}m 이내 단지는 거의 없습니다.`,
        fix: { stationMax: trimNum(v * 1000) },
        fixLabel: `${v}km(${trimNum(v * 1000)}m)로 바꾸기`,
      });
    }
  }
  for (const [minKey, maxKey, group] of RANGE_PAIRS) {
    const [lo, hi] = [n(minKey), n(maxKey)];
    if (lo != null && hi != null && lo > hi) {
      issues.push({
        group,
        key: minKey,
        message: "최솟값이 최댓값보다 큽니다.",
        fix: { [minKey]: f[maxKey], [maxKey]: f[minKey] },
        fixLabel: "최소·최대 바꾸기",
      });
    }
  }
  return issues;
}

/** 화면 상태 → API 쿼리스트링 (가격은 억 → 만원 변환) */
export function filtersToQuery(f: FilterState) {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(f)) {
    if (value === "" || value === DEFAULT_FILTERS[key as keyof FilterState]) continue;
    if (EOK_KEYS.has(key)) {
      const n = Number(value);
      if (Number.isFinite(n)) sp.set(key, String(Math.round(n * 10000)));
    } else sp.set(key, value);
  }
  return sp.toString();
}

/** 관심단지·비교용 쿼리: 지정한 단지만, 평형·기간·가격 기준은 현재 필터를 따라 같은 기준 가격으로 봅니다. */
export function scopedQuery(f: FilterState, ids: number[]) {
  const q = filtersToQuery({
    ...DEFAULT_FILTERS,
    months: f.months,
    priceBasis: f.priceBasis,
    areaMin: f.areaMin,
    areaMax: f.areaMax,
    sort: f.sort,
  });
  return `${q ? `${q}&` : ""}ids=${ids.join(",")}`;
}
