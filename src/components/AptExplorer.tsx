"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { computeBudget, DEFAULT_BUDGET_INPUT, type BudgetInput } from "@/lib/budget";
import { formatPrice } from "@/lib/format";
import { useStored } from "@/lib/useStored";
import BudgetPanel from "./BudgetPanel";
import CompareDrawer from "./CompareDrawer";
import ComplexDetail from "./ComplexDetail";
import ComplexList from "./ComplexList";
import FilterPanel from "./FilterPanel";
import {
  FILTER_GROUPS,
  filterIssues,
  filtersToQuery,
  groupActive,
  groupReset,
  resetAllFilters,
  scopedQuery,
  type ComplexRow,
  type FilterState,
  type Region,
  type SortKey,
} from "./types";

const ComplexMap = dynamic(() => import("./ComplexMap"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-gray-500">지도 불러오는 중…</div>,
});

export type View = "split" | "list" | "map";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "price_desc", label: "실거래가 높은순" },
  { value: "price_asc", label: "실거래가 낮은순" },
  { value: "ppp_desc", label: "3.3㎡당 실거래가 높은순" },
  { value: "ask_asc", label: "호가 낮은순" },
  { value: "ask_desc", label: "호가 높은순" },
  { value: "gap_asc", label: "호가 괴리 낮은순" },
  { value: "households_desc", label: "세대수 많은순" },
  { value: "year_desc", label: "신축순" },
  { value: "station_asc", label: "역 가까운순" },
  { value: "trades_desc", label: "거래 많은순" },
];

type Result = { query: string; items: ComplexRow[]; meta: Record<string, string> };

const NO_IDS: number[] = [];
const MAX_COMPARE = 3;
const toEok = (manwon: number) => String(Math.floor(manwon / 1000) / 10);

const DESKTOP_QUERY = "(min-width: 768px)";
const WIDE_QUERY = "(min-width: 1024px)";
function useMedia(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => true,
  );
}

/** 필터 쿼리 + 보기 모드 + 열린 상세를 하나의 URL로 */
function buildUrl(query: string, view: View, complexId: number | null) {
  const sp = new URLSearchParams(query);
  if (view !== "split") sp.set("view", view);
  if (complexId != null) sp.set("complex", String(complexId));
  const s = sp.toString();
  return s ? `?${s}` : window.location.pathname;
}

const complexFromLocation = () => {
  const v = Number(new URLSearchParams(window.location.search).get("complex"));
  return Number.isInteger(v) && v > 0 ? v : null;
};

export default function AptExplorer({
  initialFilters,
  initialView = "split",
  initialComplexId = null,
}: {
  initialFilters: FilterState;
  initialView?: View;
  initialComplexId?: number | null;
}) {
  const [filters, setFilters] = useState(initialFilters);
  const [regions, setRegions] = useState<Region[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [failedQuery, setFailedQuery] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(initialComplexId);
  const [detailId, setDetailId] = useState<number | null>(initialComplexId);
  const [view, setView] = useState<View>(initialView);
  const [showStations, setShowStations] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [relaxCounts, setRelaxCounts] = useState<{ query: string; counts: Record<string, number> } | null>(null);
  const detailPushed = useRef(false);
  const filterToggle = useRef<HTMLButtonElement>(null);
  const drawerClose = useRef<HTMLButtonElement>(null);
  const isDesktop = useMedia(DESKTOP_QUERY);
  const isWide = useMedia(WIDE_QUERY);

  const [budgetInput, setBudgetInput] = useStored<BudgetInput>("sudogwon-apt:budget", DEFAULT_BUDGET_INPUT);
  const budgetResult = useMemo(() => computeBudget({ ...DEFAULT_BUDGET_INPUT, ...budgetInput }), [budgetInput]);
  const budget = budgetResult?.budget ?? null;
  const [favoriteIds, setFavoriteIds] = useStored<number[]>("sudogwon-apt:favorites", NO_IDS);
  const favorites = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const [compareIds, setCompareIds] = useStored<number[]>("sudogwon-apt:compare", NO_IDS);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareResult, setCompareResult] = useState<{ query: string; items: ComplexRow[] } | null>(null);

  const query = filtersToQuery(filters);
  // 관심단지 보기는 지역·가격 등 탐색 조건과 무관하게 저장한 단지를 모두 보여주되, 평형·기간 기준은 그대로 씁니다.
  const fetchQuery = favoritesOnly ? scopedQuery(filters, favoriteIds) : query;
  const compareQuery = compareIds.length ? scopedQuery(filters, compareIds) : null;
  const error = failedQuery === fetchQuery;
  const loading = result?.query !== fetchQuery && !error;
  const initialLoading = result == null && !error;

  useEffect(() => {
    fetch("/api/regions")
      .then((r) => r.json())
      .then((d) => setRegions(d.regions))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/complexes?${fetchQuery}`, { signal: ctrl.signal })
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((d) => {
          setResult({ query: fetchQuery, items: d.items, meta: d.meta });
          setFailedQuery(null);
        })
        .catch((e) => {
          if (e.name !== "AbortError") setFailedQuery(fetchQuery);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [fetchQuery, reloadToken]);

  useEffect(() => {
    if (!compareQuery) return;
    const ctrl = new AbortController();
    fetch(`/api/complexes?${compareQuery}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((d) => setCompareResult({ query: compareQuery, items: d.items }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [compareQuery]);

  // 필터·보기 변경은 현재 기록 항목을 교체하므로, 상세에서 뒤로가기를 눌러도 필터가 그대로 남습니다.
  useEffect(() => {
    const timer = setTimeout(() => {
      window.history.replaceState(window.history.state, "", buildUrl(query, view, complexFromLocation()));
    }, 250);
    return () => clearTimeout(timer);
  }, [query, view]);

  useEffect(() => {
    const onPop = () => {
      const id = complexFromLocation();
      detailPushed.current = id != null && window.history.state?.complex === id;
      setDetailId(id);
      if (id != null) setSelectedId(id);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const openDetail = useCallback(
    (id: number) => {
      setSelectedId(id);
      setDetailId(id);
      const url = buildUrl(query, view, id);
      if (detailPushed.current) window.history.replaceState({ complex: id }, "", url);
      else window.history.pushState({ complex: id }, "", url);
      detailPushed.current = true;
    },
    [query, view],
  );

  const closeDetail = useCallback(() => {
    if (detailPushed.current) {
      window.history.back();
      return;
    }
    setDetailId(null);
    window.history.replaceState(null, "", buildUrl(query, view, null));
  }, [query, view]);

  const items = result?.items ?? [];
  const meta = result?.meta;
  const isSample = meta?.source !== "api";
  const showEmpty = !loading && !error && result != null && items.length === 0 && !favoritesOnly;
  const issues = filterIssues(filters);
  const activeGroups = FILTER_GROUPS.filter((g) => groupActive(filters, g));

  // 0건이면 적용된 조건을 하나씩 뺐을 때의 결과 수를 미리 알려줍니다.
  useEffect(() => {
    if (!showEmpty) return;
    const ctrl = new AbortController();
    const groups = FILTER_GROUPS.filter((g) => groupActive(filters, g));
    Promise.all(
      groups.map((g) =>
        fetch(`/api/complexes?${filtersToQuery({ ...filters, ...groupReset(g) })}`, { signal: ctrl.signal })
          .then((r) => r.json())
          .then((d) => [g.id, d.items.length] as const),
      ),
    )
      .then((pairs) => setRelaxCounts({ query, counts: Object.fromEntries(pairs) }))
      .catch(() => {});
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showEmpty, query]);

  const onChange = useCallback((patch: Partial<FilterState>) => setFilters((f) => ({ ...f, ...patch })), []);
  const onBudgetInput = useCallback(
    (patch: Partial<BudgetInput>) => setBudgetInput((b) => ({ ...DEFAULT_BUDGET_INPUT, ...b, ...patch })),
    [setBudgetInput],
  );
  const budgetEok = budget != null ? toEok(budget) : null;
  const budgetApplied =
    budgetEok == null
      ? null
      : filters.priceMax === budgetEok && filters.priceMin === ""
        ? "trade"
        : filters.askMax === budgetEok && filters.askMin === ""
          ? "ask"
          : null;
  const applyBudget = useCallback(
    (basis: "trade" | "ask") => {
      if (budgetEok == null) return;
      setFavoritesOnly(false);
      onChange(
        basis === "trade"
          ? { priceMin: "", priceMax: budgetEok, askMin: "", askMax: "" }
          : { askMin: "", askMax: budgetEok, priceMin: "", priceMax: "" },
      );
    },
    [budgetEok, onChange],
  );
  const toggleFavorite = useCallback(
    (id: number) => setFavoriteIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])),
    [setFavoriteIds],
  );
  const toggleCompare = useCallback(
    (id: number) =>
      setCompareIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : ids.length >= MAX_COMPARE ? ids : [...ids, id])),
    [setCompareIds],
  );
  const compareItems = compareResult?.query === compareQuery ? compareResult.items : [];
  const compareNames = new Map([...items, ...compareItems].map((c) => [c.id, c.name]));
  const closeCompare = useCallback(() => setCompareOpen(false), []);
  const areaLabel =
    filters.areaMin || filters.areaMax
      ? `전용 ${filters.areaMin || 0}~${filters.areaMax || ""}㎡ 중 84㎡에 가까운 평형`
      : "평형 미선택 → 84㎡에 가장 가까운 평형";
  const resetAll = useCallback(() => setFilters((f) => resetAllFilters(f)), []);
  const retry = useCallback(() => setReloadToken((t) => t + 1), []);

  const closeFilters = useCallback(() => {
    setFiltersOpen(false);
    filterToggle.current?.focus();
  }, []);
  const drawerModal = filtersOpen && !isWide;
  useEffect(() => {
    if (!drawerModal) return;
    drawerClose.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeFilters();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerModal, closeFilters]);

  const mapVisible = view === "map" || (view === "split" && isDesktop);
  const countText = initialLoading ? "—" : items.length.toLocaleString("ko-KR");
  const counts = relaxCounts?.query === query ? relaxCounts.counts : null;

  const emptyState = favoritesOnly ? (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm text-gray-600">
      <p className="text-base font-medium text-gray-800">
        {favoriteIds.length ? "현재 평형 조건에 맞는 관심단지가 없습니다" : "저장한 관심단지가 없습니다"}
      </p>
      <p>{favoriteIds.length ? "평형 조건을 바꾸거나 전체 결과로 돌아가세요." : "카드의 ☆ 버튼으로 관심단지를 저장하세요."}</p>
      <button type="button" onClick={() => setFavoritesOnly(false)} className="mt-1 text-xs text-indigo-700 underline underline-offset-2">
        전체 결과 보기
      </button>
    </div>
  ) : (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-gray-600">
      <p className="text-base font-medium text-gray-800">조건에 맞는 단지가 없습니다</p>
      {issues.length > 0 && (
        <div className="w-full max-w-sm rounded-md bg-rose-50 p-3 text-left text-xs text-rose-700">
          <p className="mb-1 font-semibold">입력값을 확인해 주세요</p>
          <ul className="space-y-1.5">
            {issues.map((i) => (
              <li key={i.key + i.message} className="flex flex-wrap items-center gap-2">
                <span>
                  {FILTER_GROUPS.find((g) => g.id === i.group)?.label}: {i.message}
                </span>
                {i.fix && (
                  <button
                    type="button"
                    onClick={() => onChange(i.fix!)}
                    className="rounded border border-rose-200 bg-white px-1.5 py-0.5 font-medium hover:bg-rose-100"
                  >
                    {i.fixLabel}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {activeGroups.length > 0 ? (
        <>
          <p>아래 조건 중 하나를 빼 보세요.</p>
          <div className="flex max-w-sm flex-wrap justify-center gap-1.5">
            {activeGroups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => onChange(groupReset(g))}
                className="min-h-9 rounded-full border border-indigo-200 bg-white px-3 text-xs text-indigo-700 hover:bg-indigo-50"
              >
                {g.label} 빼기{counts && counts[g.id] != null ? ` → ${counts[g.id].toLocaleString("ko-KR")}개` : ""}
              </button>
            ))}
          </div>
          <button type="button" onClick={resetAll} className="text-xs text-gray-600 underline underline-offset-2 hover:text-indigo-700">
            전체 초기화
          </button>
        </>
      ) : (
        <p>가격 범위나 평형 조건을 넓혀 보세요.</p>
      )}
    </div>
  );

  return (
    <>
      <div className="flex h-dvh flex-col" inert={detailId != null || compareOpen}>
        <a
          href="#results"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[3000] focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:shadow"
        >
          결과 목록으로 건너뛰기
        </a>
        <header className="flex items-center justify-between gap-3 border-b border-gray-200 bg-white px-3 py-2 sm:px-4 sm:py-2.5">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              ref={filterToggle}
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="filter-panel"
              className="min-h-9 shrink-0 whitespace-nowrap rounded-md border border-gray-300 px-2.5 text-sm font-medium lg:hidden"
              onClick={() => setFiltersOpen((v) => !v)}
            >
              필터{activeGroups.length ? ` ${activeGroups.length}` : ""}
            </button>
            <h1 className="truncate text-base font-bold tracking-tight [word-break:keep-all] sm:text-lg">
              수도권 아파트 <span className="text-indigo-600">단지 탐색</span>
            </h1>
            {meta && (
              <span
                className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  isSample ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"
                }`}
                title={`적재: ${meta.ingested_at ?? "-"}`}
              >
                {isSample ? "샘플 데이터" : "공공데이터 API"}
                <span className="hidden sm:inline">
                  {" "}
                  · 단지 {Number(meta.complex_count ?? 0).toLocaleString("ko-KR")} · 거래{" "}
                  {Number(meta.trade_count ?? 0).toLocaleString("ko-KR")}건 · 호가{" "}
                  {Number(meta.listing_count ?? 0).toLocaleString("ko-KR")}건
                </span>
              </span>
            )}
          </div>
          <div className="hidden text-xs text-gray-500 xl:block">
            국토교통부 실거래가 · K-apt 단지정보 · 호가 {meta?.listing_sources?.includes("sample") ? "(샘플)" : meta?.listing_sources || "-"}
          </div>
        </header>

        <div className="relative flex min-h-0 flex-1">
          {drawerModal && <div className="absolute inset-0 z-[1400] bg-black/30" onClick={closeFilters} aria-hidden />}
          <aside
            id="filter-panel"
            role={drawerModal ? "dialog" : undefined}
            aria-modal={drawerModal || undefined}
            aria-label="필터"
            className={`${
              filtersOpen ? "absolute inset-y-0 left-0 z-[1500] flex shadow-xl" : "hidden"
            } w-[88vw] max-w-sm shrink-0 flex-col border-r border-gray-200 bg-white lg:static lg:flex lg:w-80 lg:shadow-none`}
          >
            <div className="flex items-center justify-between border-b border-gray-200 px-4 py-2 lg:hidden">
              <h2 className="font-bold">필터</h2>
              <button
                ref={drawerClose}
                type="button"
                onClick={closeFilters}
                aria-label="필터 닫기"
                className="min-h-10 min-w-10 rounded-md text-lg text-gray-600 hover:bg-gray-100"
              >
                ✕
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <BudgetPanel input={{ ...DEFAULT_BUDGET_INPUT, ...budgetInput }} onInput={onBudgetInput} result={budgetResult} onApply={applyBudget} applied={budgetApplied} />
              <FilterPanel filters={filters} regions={regions} onChange={onChange} onResetAll={resetAll} />
            </div>
            <div className="border-t border-gray-200 bg-white p-3 lg:hidden">
              <button
                type="button"
                onClick={closeFilters}
                className="min-h-11 w-full rounded-md bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                {loading ? "검색 중…" : `${countText}개 단지 보기`}
              </button>
            </div>
          </aside>

          <main className="flex min-w-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-gray-200 bg-white px-3 py-2 sm:px-4">
              <div className="order-1 whitespace-nowrap text-sm sm:mr-auto" role="status" aria-live="polite">
                {favoritesOnly && <span className="mr-1 text-amber-600">★ 관심</span>}
                <b className="text-indigo-700">{countText}</b>개 단지
                {budget != null && (
                  <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-xs text-indigo-700" title="갈아타기 매수 가능 예산 (필터 패널에서 수정)">
                    예산 {formatPrice(budget)}
                  </span>
                )}
                {loading && !initialLoading && <span className="ml-2 text-xs text-gray-500">검색 중…</span>}
              </div>
              <div className="order-3 flex w-full items-center gap-2 sm:order-2 sm:w-auto">
                <select
                  aria-label="정렬"
                  className="min-h-9 min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-2 text-base sm:max-w-[13rem] sm:flex-none sm:text-sm"
                  value={filters.sort}
                  onChange={(e) => onChange({ sort: e.target.value as SortKey })}
                >
                  {SORTS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-pressed={favoritesOnly}
                  onClick={() => setFavoritesOnly((v) => !v)}
                  title="저장한 관심단지만 보기 (평형·기간 조건만 적용)"
                  className={`min-h-9 shrink-0 whitespace-nowrap rounded-md border px-2.5 text-sm ${
                    favoritesOnly ? "border-amber-400 bg-amber-50 font-semibold text-amber-800" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {favoritesOnly ? "★" : "☆"} 관심 {favoriteIds.length}
                </button>
                {mapVisible && (
                  <label className="flex min-h-9 items-center gap-1 whitespace-nowrap text-xs text-gray-700">
                    <input type="checkbox" checked={showStations} onChange={(e) => setShowStations(e.target.checked)} />
                    지하철역 표시
                  </label>
                )}
              </div>
              <div className="order-2 flex overflow-hidden rounded-md border border-gray-300 text-sm sm:order-3" role="group" aria-label="보기 방식">
                {(
                  [
                    ["split", "목록+지도"],
                    ["list", "목록"],
                    ["map", "지도"],
                  ] as [View, string][]
                ).map(([v, label]) => {
                  // 휴대폰에서는 목록+지도를 동시에 띄우지 않으므로 목록/지도 두 개만 보여줍니다.
                  if (!isDesktop && v === "split") return null;
                  const active = view === v || (!isDesktop && v === "list" && view === "split");
                  return (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setView(v)}
                      className={`min-h-9 whitespace-nowrap px-2.5 ${active ? "bg-indigo-600 text-white" : "bg-white text-gray-700 hover:bg-gray-50"}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex min-h-0 flex-1">
              {view !== "map" && (
                <section
                  id="results"
                  tabIndex={-1}
                  aria-label="검색 결과"
                  className={`${view === "split" ? "w-full md:w-[420px] md:shrink-0 md:border-r" : "flex-1"} overflow-y-auto border-gray-200 bg-white`}
                >
                  <ComplexList
                    priceBasis={filters.priceBasis}
                    budget={budget}
                    favorites={favorites}
                    onToggleFavorite={toggleFavorite}
                    compareIds={compareIds}
                    compareFull={compareIds.length >= MAX_COMPARE}
                    onToggleCompare={toggleCompare}
                    items={items}
                    selectedId={selectedId}
                    loading={initialLoading}
                    error={error}
                    onRetry={retry}
                    empty={emptyState}
                    mapVisible={mapVisible}
                    onSelect={setSelectedId}
                    onOpenDetail={openDetail}
                  />
                </section>
              )}
              {/* 지도는 보기 전환 중에도 마운트해 두어 위치·줌을 유지합니다. 숨김 해제 시 ComplexMap이 invalidateSize를 호출합니다. */}
              <section className={`${mapVisible ? "block" : "hidden"} relative min-w-0 flex-1`} aria-label="지도">
                <ComplexMap
                  items={items}
                  selectedId={selectedId}
                  showStations={showStations}
                  loading={loading}
                  budget={budget}
                  onSelect={setSelectedId}
                  onOpenDetail={openDetail}
                />
                {error && view === "map" && (
                  <div className="absolute inset-x-0 top-3 z-[1000] mx-auto w-fit rounded-md bg-white px-3 py-2 text-sm text-gray-700 shadow" role="alert">
                    데이터를 불러오지 못했습니다.{" "}
                    <button type="button" onClick={retry} className="font-semibold text-indigo-700 underline">
                      다시 시도
                    </button>
                  </div>
                )}
              </section>
            </div>
          </main>
        </div>
      </div>

      {compareIds.length > 0 && !compareOpen && (
        <div className="pointer-events-none fixed inset-x-0 bottom-3 z-[1200] flex justify-center px-3" inert={detailId != null}>
          <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full border border-emerald-200 bg-white py-1.5 pr-1.5 pl-3 shadow-lg" role="region" aria-label="비교 목록">
            <span className="shrink-0 text-xs font-semibold text-emerald-700">비교 {compareIds.length}/{MAX_COMPARE}</span>
            <div className="flex min-w-0 gap-1 overflow-x-auto">
              {compareIds.map((id) => (
                <span key={id} className="flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-50 py-0.5 pr-0.5 pl-2 text-xs text-emerald-900">
                  <span className="max-w-[7rem] truncate">{compareNames.get(id) ?? "…"}</span>
                  <button
                    type="button"
                    onClick={() => toggleCompare(id)}
                    aria-label={`${compareNames.get(id) ?? "단지"} 비교에서 빼기`}
                    className="min-h-6 min-w-6 rounded-full text-emerald-700 hover:bg-emerald-100"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              className="min-h-9 shrink-0 rounded-full bg-emerald-600 px-3 text-xs font-semibold whitespace-nowrap text-white hover:bg-emerald-700"
            >
              나란히 비교
            </button>
          </div>
        </div>
      )}

      {compareOpen && (
        <CompareDrawer
          ids={compareIds}
          items={compareItems}
          loading={compareResult?.query !== compareQuery}
          budget={budget}
          priceBasis={filters.priceBasis}
          areaLabel={areaLabel}
          onRemove={(id) => {
            if (compareIds.length === 1) setCompareOpen(false);
            toggleCompare(id);
          }}
          onOpenDetail={(id) => {
            setCompareOpen(false);
            openDetail(id);
          }}
          onClose={closeCompare}
        />
      )}

      {detailId != null && (
        <ComplexDetail id={detailId} onClose={closeDetail} favorite={favorites.has(detailId)} onToggleFavorite={() => toggleFavorite(detailId)} />
      )}
    </>
  );
}
