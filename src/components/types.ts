import type { ComplexRow, SortKey } from "@/lib/query";

export type { ComplexRow, SortKey };

export type Region = { sido: string; sigungu: string; dong: string; count: number };

export type FilterState = {
  sido: string;
  sigungu: string;
  dong: string;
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
  sido: "",
  sigungu: "",
  dong: "",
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

const EOK_KEYS = new Set(["priceMin", "priceMax", "askMin", "askMax"]);

export function filtersFromParams(sp: Record<string, string | string[] | undefined>): FilterState {
  const out = { ...DEFAULT_FILTERS } as Record<string, string>;
  for (const key of Object.keys(DEFAULT_FILTERS)) {
    const v = sp[key];
    if (typeof v === "string") out[key] = EOK_KEYS.has(key) ? String(Number(v) / 10000) : v;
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
