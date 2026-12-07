"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import ComplexDetail from "./ComplexDetail";
import ComplexList from "./ComplexList";
import FilterPanel from "./FilterPanel";
import { filtersToQuery, resetAllFilters, type ComplexRow, type FilterState, type Region, type SortKey } from "./types";

const ComplexMap = dynamic(() => import("./ComplexMap"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-gray-400">지도 불러오는 중…</div>,
});

type View = "split" | "list" | "map";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "price_desc", label: "가격 높은순" },
  { value: "price_asc", label: "가격 낮은순" },
  { value: "ppp_desc", label: "3.3㎡당 가격순" },
  { value: "ask_asc", label: "호가 낮은순" },
  { value: "ask_desc", label: "호가 높은순" },
  { value: "gap_asc", label: "호가 괴리 낮은순" },
  { value: "households_desc", label: "세대수 많은순" },
  { value: "year_desc", label: "신축순" },
  { value: "station_asc", label: "역 가까운순" },
  { value: "trades_desc", label: "거래 많은순" },
];

type Result = { query: string; items: ComplexRow[]; meta: Record<string, string> };

export default function AptExplorer({ initialFilters }: { initialFilters: FilterState }) {
  const [filters, setFilters] = useState(initialFilters);
  const [regions, setRegions] = useState<Region[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [view, setView] = useState<View>("split");
  const [showStations, setShowStations] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const query = filtersToQuery(filters);
  const loading = result?.query !== query;

  useEffect(() => {
    fetch("/api/regions")
      .then((r) => r.json())
      .then((d) => setRegions(d.regions))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
      fetch(`/api/complexes?${query}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((d) => setResult({ query, items: d.items, meta: d.meta }))
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query]);

  const onChange = useCallback((patch: Partial<FilterState>) => setFilters((f) => ({ ...f, ...patch })), []);
  const resetAll = useCallback(() => setFilters((f) => resetAllFilters(f)), []);
  const closeDetail = useCallback(() => setDetailId(null), []);

  const items = result?.items ?? [];
  const meta = result?.meta;
  const isSample = meta?.source !== "api";

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-2.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="rounded border border-gray-200 px-2 py-1 text-sm lg:hidden"
            onClick={() => setFiltersOpen((v) => !v)}
          >
            필터
          </button>
          <h1 className="text-lg font-bold tracking-tight">
            수도권 아파트 <span className="text-indigo-600">단지 탐색</span>
          </h1>
          {meta && (
            <span
              className={`hidden rounded-full px-2 py-0.5 text-[11px] font-medium sm:inline ${
                isSample ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"
              }`}
              title={`적재: ${meta.ingested_at ?? "-"}`}
            >
              {isSample ? "샘플 데이터" : "공공데이터 API"} · 단지 {Number(meta.complex_count ?? 0).toLocaleString("ko-KR")} · 거래{" "}
              {Number(meta.trade_count ?? 0).toLocaleString("ko-KR")}건 · 호가{" "}
              {Number(meta.listing_count ?? 0).toLocaleString("ko-KR")}건
            </span>
          )}
        </div>
        <div className="text-xs text-gray-400">
          국토교통부 실거래가 · K-apt 단지정보 · 호가 {meta?.listing_sources?.includes("sample") ? "(샘플)" : meta?.listing_sources || "-"}
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <aside
          className={`${filtersOpen ? "absolute inset-y-0 left-0 z-[1500] shadow-xl" : "hidden"} w-80 shrink-0 overflow-y-auto border-r border-gray-200 bg-white lg:static lg:block lg:shadow-none`}
        >
          <FilterPanel filters={filters} regions={regions} onChange={onChange} onResetAll={resetAll} />
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-gray-200 bg-white px-4 py-2">
            <div className="text-sm">
              <b className="text-indigo-700">{items.length.toLocaleString("ko-KR")}</b>개 단지
              {loading && <span className="ml-2 text-xs text-gray-400">검색 중…</span>}
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="정렬"
                className="rounded-md border border-gray-200 bg-white px-2 py-1 text-sm"
                value={filters.sort}
                onChange={(e) => onChange({ sort: e.target.value as SortKey })}
              >
                {SORTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-xs text-gray-600">
                <input type="checkbox" checked={showStations} onChange={(e) => setShowStations(e.target.checked)} />
                역 표시
              </label>
              <div className="flex overflow-hidden rounded-md border border-gray-200 text-sm">
                {(
                  [
                    ["split", "목록+지도"],
                    ["list", "목록"],
                    ["map", "지도"],
                  ] as [View, string][]
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setView(v)}
                    className={`px-2.5 py-1 ${view === v ? "bg-indigo-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex min-h-0 flex-1">
            {view !== "map" && (
              <section
                className={`${view === "split" ? "w-full md:w-[420px] md:shrink-0 md:border-r" : "flex-1"} overflow-y-auto border-gray-200 bg-white`}
              >
                <ComplexList items={items} selectedId={selectedId} onSelect={setSelectedId} onOpenDetail={setDetailId} />
              </section>
            )}
            {view !== "list" && (
              <section className={`${view === "split" ? "hidden md:block" : "block"} relative min-w-0 flex-1`}>
                <ComplexMap
                  items={items}
                  selectedId={selectedId}
                  showStations={showStations}
                  onSelect={setSelectedId}
                  onOpenDetail={setDetailId}
                />
              </section>
            )}
          </div>
        </main>
      </div>

      {detailId != null && <ComplexDetail id={detailId} onClose={closeDetail} />}
    </div>
  );
}
