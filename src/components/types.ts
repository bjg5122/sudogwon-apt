import type { ComplexRow, SortKey } from "@/lib/query";
import { legacyRegion, serializeRegions } from "@/lib/regions";

export type { ComplexRow, SortKey };

export type Region = { sido: string; sigungu: string; dong: string; count: number };

export type FilterState = {
  regions: string; // serializeRegions() 형식, 예: "서울특별시|강남구,경기도|성남시 분당구"
  q: string;
  months: string;
  priceBasis: "latest" | "avg";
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
  priceBasis: "latest",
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
  { id: "trade", label: "실거래가", keys: ["months", "priceBasis", "priceMin", "priceMax"] },
  { id: "ask", label: "호가", keys: ["askMin", "askMax"] },
  { id: "gap", label: "실거래 대비 괴리", keys: ["gapMin", "gapMax"] },
  { id: "area", label: "평형", keys: ["areaMin", "areaMax"] },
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

export function filtersFromParams(sp: Record<string, string | string[] | undefined>): FilterState {
  const out = { ...DEFAULT_FILTERS } as Record<string, string>;
  for (const key of Object.keys(DEFAULT_FILTERS)) {
    const v = sp[key];
    if (typeof v === "string") out[key] = EOK_KEYS.has(key) ? String(Number(v) / 10000) : v;
  }
  if (typeof sp.regions !== "string" && typeof sp.sido === "string") {
    const str = (v: unknown) => (typeof v === "string" ? v : undefined);
    out.regions = serializeRegions(legacyRegion(sp.sido, str(sp.sigungu), str(sp.dong)));
  }
  return out as FilterState;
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
