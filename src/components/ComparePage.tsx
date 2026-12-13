"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { computeBudget, DEFAULT_BUDGET_INPUT, type BudgetInput } from "@/lib/budget";
import { MAX_COMPARE, useCompareIds, useHome } from "@/lib/compare";
import {
  budgetDiffLabel,
  formatAskRange,
  formatDate,
  formatDiff,
  formatDistance,
  formatGap,
  formatPrice,
  formatPriceShort,
  formatType,
  gapClass,
  priceBasisLabel,
} from "@/lib/format";
import { useStored } from "@/lib/useStored";
import { DEFAULT_FILTERS, scopedQuery, type ComplexRow, type FilterState } from "./types";

const AREA_OPTIONS = [
  { label: "대표 평형(84㎡ 근처)", min: "", max: "" },
  { label: "59㎡대", min: "", max: "60" },
  { label: "84㎡대", min: "60", max: "85" },
  { label: "85~135㎡", min: "85", max: "135" },
  { label: "135㎡ 이상", min: "135", max: "" },
];
const MONTH_OPTIONS = ["3", "6", "12", "24"];

function Diff({ price, base, suffix }: { price: number | null; base: number | null; suffix: [string, string] }) {
  if (price == null || base == null) return <span className="text-gray-400">-</span>;
  const d = price - base;
  if (d === 0) return <span className="font-semibold text-gray-700">같음</span>;
  return (
    <span className={`font-semibold ${d > 0 ? "text-rose-700" : "text-emerald-700"}`}>
      {formatDiff(d)} {d > 0 ? suffix[0] : suffix[1]}
    </span>
  );
}

function BudgetDiff({ price, budget }: { price: number | null; budget: number | null }) {
  if (price == null || budget == null) return <span className="text-gray-400">-</span>;
  const { text, over } = budgetDiffLabel(price, budget);
  return <span className={`font-semibold ${over ? "text-rose-700" : "text-emerald-700"}`}>{text}</span>;
}

type SearchState = { q: string; items: ComplexRow[] } | null;

export default function ComparePage() {
  const { ids, setIds, toggle, add } = useCompareIds();
  const { home, setHome } = useHome();
  const [budgetInput] = useStored<BudgetInput>("sudogwon-apt:budget", DEFAULT_BUDGET_INPUT);
  const budget = useMemo(() => computeBudget({ ...DEFAULT_BUDGET_INPUT, ...budgetInput })?.budget ?? null, [budgetInput]);

  const [areaIdx, setAreaIdx] = useState(0);
  const [months, setMonths] = useState("12");
  const [priceBasis, setPriceBasis] = useState<FilterState["priceBasis"]>("recent");
  const filters: FilterState = {
    ...DEFAULT_FILTERS,
    months,
    priceBasis,
    areaMin: AREA_OPTIONS[areaIdx].min,
    areaMax: AREA_OPTIONS[areaIdx].max,
  };

  // 우리집은 비교 목록에 없더라도 기준값 계산을 위해 함께 불러옵니다.
  const fetchIds = useMemo(() => [...new Set(home ? [home.id, ...ids] : ids)], [home, ids]);
  const query = fetchIds.length ? scopedQuery(filters, fetchIds) : null;
  const [result, setResult] = useState<{ query: string; items: ComplexRow[] } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!query) return;
    const ctrl = new AbortController();
    fetch(`/api/complexes?${query}`, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => {
        setResult({ query, items: d.items });
        setFailed(null);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setFailed(query);
      });
    return () => ctrl.abort();
  }, [query]);
  const loading = query != null && result?.query !== query && failed !== query;
  const items = result?.query === query ? result.items : [];
  const byId = new Map(items.map((c) => [c.id, c]));
  const homeRow = home ? (byId.get(home.id) ?? null) : null;
  const ordered = home && ids.includes(home.id) ? [home.id, ...ids.filter((id) => id !== home.id)] : ids;
  const cols = ordered.map((id) => byId.get(id)).filter((c): c is ComplexRow => c != null);
  const missing = ordered.length - cols.length;

  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState<SearchState>(null);
  const q = searchText.trim();
  useEffect(() => {
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      const sp = new URLSearchParams({ q, sort: "trades_desc" });
      fetch(`/api/complexes?${sp}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((d) => setSearch({ q, items: d.items.slice(0, 8) }))
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q]);
  const searchItems = search?.q === q ? search.items : [];

  const full = ids.length >= MAX_COMPARE;
  const minOf = (f: (c: ComplexRow) => number | null) => {
    const vals = cols.map(f).filter((v): v is number => v != null);
    return vals.length > 1 ? Math.min(...vals) : null;
  };
  const cheapest = minOf((c) => c.rep_price);
  const closest = minOf((c) => c.station_distance_m);

  const rows: { label: string; render: (c: ComplexRow) => React.ReactNode }[] = [
    { label: "지역", render: (c) => `${c.sigungu} ${c.dong}` },
    {
      label: "기준 평형",
      render: (c) => <span className="font-semibold text-indigo-700">{c.rep_type != null ? `전용 ${formatType(c.rep_type)}` : "-"}</span>,
    },
    {
      label: "실거래가",
      render: (c) =>
        c.rep_price != null ? (
          <>
            <div className={`text-sm font-bold ${c.rep_price === cheapest ? "text-emerald-700" : "text-gray-900"}`}>{formatPrice(c.rep_price)}</div>
            <div className="text-[10px] text-gray-500">
              {priceBasisLabel(c.rep_price_n, priceBasis)} · {formatDate(c.rep_last_date)}
            </div>
          </>
        ) : (
          <span className="text-gray-400">기간 내 거래 없음</span>
        ),
    },
    ...(homeRow
      ? [
          {
            label: "우리집 대비",
            render: (c: ComplexRow) =>
              c.id === homeRow.id ? (
                <span className="text-gray-500">기준</span>
              ) : (
                <Diff price={c.rep_price} base={homeRow.rep_price} suffix={["비쌈", "저렴"]} />
              ),
          },
        ]
      : []),
    ...(budget != null ? [{ label: "예산 대비", render: (c: ComplexRow) => <BudgetDiff price={c.rep_price} budget={budget} /> }] : []),
    {
      label: "호가",
      render: (c) =>
        c.listing_count > 0 ? (
          <>
            <div className="font-semibold">{formatAskRange(c.ask_min, c.ask_max)}</div>
            <div className="text-[10px] text-gray-500">매물 {c.listing_count}건</div>
          </>
        ) : (
          <span className="text-gray-400">매물 없음</span>
        ),
    },
    { label: "실거래 대비 호가", render: (c) => <span className={`font-medium ${gapClass(c.ask_gap_pct)}`}>{formatGap(c.ask_gap_pct)}</span> },
    { label: "3.3㎡당", render: (c) => formatPrice(c.rep_ppp) },
    { label: "세대수", render: (c) => (c.households ? `${c.households.toLocaleString("ko-KR")}세대` : "-") },
    { label: "준공", render: (c) => (c.build_year ? `${c.build_year}년` : "-") },
    { label: "거래 수", render: (c) => `${c.trade_count.toLocaleString("ko-KR")}건` },
    {
      label: "가까운 역",
      render: (c) =>
        c.station_name ? (
          <span className={c.station_distance_m === closest ? "font-semibold text-emerald-700" : ""}>
            {c.station_name}역
            <br />
            <span className="text-[10px] text-gray-500">{formatDistance(c.station_distance_m)}</span>
          </span>
        ) : (
          "-"
        ),
    },
    {
      label: "평형별 시세",
      render: (c) => (
        <ul className="space-y-0.5 text-[11px]">
          {c.types.map((t) => (
            <li key={t.t} className={t.t === c.rep_type ? "font-semibold text-indigo-700" : "text-gray-700"}>
              {formatType(t.t)} {t.price != null ? formatPriceShort(t.price) : "-"}
              {t.ask_min != null && <span className="text-gray-500"> · 호가 {formatPriceShort(t.ask_min)}~</span>}
            </li>
          ))}
          {c.types.length === 0 && <li className="text-gray-400">-</li>}
        </ul>
      ),
    },
  ];

  const selectClass = "min-h-9 rounded-md border border-gray-300 bg-white px-2 text-sm";

  return (
    <div className="min-h-dvh bg-gray-50">
      <header className="sticky top-0 z-20 border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Link href="/" className="min-h-9 rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">
            ← 단지 탐색
          </Link>
          <h1 className="text-lg font-bold">
            단지 비교{" "}
            <span className="text-sm font-normal text-gray-500">
              {ids.length}/{MAX_COMPARE}
            </span>
          </h1>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-gray-600">
              평형
              <select className={selectClass} value={areaIdx} onChange={(e) => setAreaIdx(Number(e.target.value))}>
                {AREA_OPTIONS.map((o, i) => (
                  <option key={o.label} value={i}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-gray-600">
              기간
              <select className={selectClass} value={months} onChange={(e) => setMonths(e.target.value)}>
                {MONTH_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    최근 {m}개월
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-gray-600">
              가격 기준
              <select className={selectClass} value={priceBasis} onChange={(e) => setPriceBasis(e.target.value as FilterState["priceBasis"])}>
                <option value="recent">최근 거래가</option>
                <option value="avg">기간 평균</option>
              </select>
            </label>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-4">
        <section className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <h2 className="text-sm font-bold text-amber-900">우리집</h2>
            {home ? (
              <div className="mt-2 space-y-2">
                <p className="text-sm">
                  <span className="font-semibold">{home.name}</span>
                  {homeRow?.rep_price != null && (
                    <span className="ml-2 text-gray-600">
                      {formatPrice(homeRow.rep_price)}
                      {homeRow.rep_type != null && ` · 전용 ${formatType(homeRow.rep_type)}`}
                    </span>
                  )}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ids.includes(home.id) ? (
                    <span className="rounded-md bg-white px-2 py-1 text-xs text-amber-800">비교 목록에 들어 있음</span>
                  ) : (
                    <button
                      type="button"
                      disabled={full}
                      onClick={() => add(home.id)}
                      className="min-h-8 rounded-md bg-amber-500 px-3 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
                    >
                      우리집 비교에 추가
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setHome(null)}
                    className="min-h-8 rounded-md border border-amber-300 bg-white px-2 text-xs text-amber-800 hover:bg-amber-100"
                  >
                    등록 해제
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-xs text-amber-900">
                아직 등록하지 않았습니다. 오른쪽 검색 결과나 단지 상세 화면에서 &lsquo;우리집으로 등록&rsquo;을 누르세요.
              </p>
            )}
          </div>

          <div className="rounded-lg border border-gray-200 bg-white p-3">
            <label htmlFor="compare-search" className="text-sm font-bold">
              단지 찾아서 추가
            </label>
            <input
              id="compare-search"
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="단지 이름 두 글자 이상 (예: 래미안, 헬리오)"
              className="mt-2 min-h-10 w-full rounded-md border border-gray-300 px-3 text-sm"
            />
            {q.length >= 2 && (
              <ul className="mt-2 divide-y divide-gray-100">
                {searchItems.map((c) => {
                  const inCompare = ids.includes(c.id);
                  const isHome = home?.id === c.id;
                  return (
                    <li key={c.id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{c.name}</span>
                        <span className="ml-1.5 text-xs text-gray-500">
                          {c.sigungu} {c.dong}
                          {c.rep_price != null && ` · ${formatPriceShort(c.rep_price)}`}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => toggle(c.id)}
                        disabled={!inCompare && full}
                        className={`min-h-8 rounded-md border px-2 text-xs ${
                          inCompare ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-gray-300 text-gray-700 hover:bg-gray-50"
                        } disabled:opacity-50`}
                      >
                        {inCompare ? "✓ 비교 중" : "+ 비교"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setHome(isHome ? null : { id: c.id, name: c.name })}
                        className={`min-h-8 rounded-md border px-2 text-xs ${
                          isHome ? "border-amber-300 bg-amber-50 text-amber-800" : "border-gray-300 text-gray-700 hover:bg-gray-50"
                        }`}
                      >
                        {isHome ? "우리집 ✓" : "우리집으로 등록"}
                      </button>
                    </li>
                  );
                })}
                {search?.q === q && searchItems.length === 0 && <li className="py-2 text-xs text-gray-500">검색 결과가 없습니다.</li>}
              </ul>
            )}
            {full && <p className="mt-2 text-xs text-rose-700">비교는 최대 {MAX_COMPARE}개까지입니다. 빼고 추가하세요.</p>}
          </div>
        </section>

        <section className="rounded-lg border border-gray-200 bg-white">
          <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-3 py-2">
            <p className="text-xs text-gray-500">
              가격은 단지별 기준 평형 · {AREA_OPTIONS[areaIdx].label} · 최근 {months}개월
            </p>
            {ids.length > 0 && (
              <button type="button" onClick={() => setIds([])} className="text-xs text-gray-600 underline underline-offset-2 hover:text-rose-700">
                전체 비우기
              </button>
            )}
          </div>
          {ids.length === 0 ? (
            <p className="p-10 text-center text-sm text-gray-500">
              비교할 단지가 없습니다. 위에서 검색하거나, 탐색 화면 카드의 &lsquo;+ 비교&rsquo;로 담으세요.
            </p>
          ) : failed === query ? (
            <p className="p-10 text-center text-sm text-rose-700">불러오지 못했습니다. 잠시 후 다시 시도하세요.</p>
          ) : loading && cols.length === 0 ? (
            <p className="p-10 text-center text-sm text-gray-500">불러오는 중…</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="sticky left-0 z-10 w-24 min-w-24 bg-white p-2" />
                    {cols.map((c) => {
                      const isHome = home?.id === c.id;
                      return (
                        <th key={c.id} scope="col" className={`w-40 min-w-40 p-2 align-top ${isHome ? "bg-amber-50" : ""}`}>
                          {isHome && <div className="mb-0.5 text-[10px] font-bold text-amber-700">우리집</div>}
                          <div className="font-bold text-gray-900 [word-break:keep-all]">{c.name}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            <Link
                              href={`/?complex=${c.id}`}
                              className="min-h-7 rounded border border-indigo-200 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50"
                            >
                              상세
                            </Link>
                            <button
                              type="button"
                              onClick={() => toggle(c.id)}
                              aria-label={`${c.name} 비교에서 빼기`}
                              className="min-h-7 rounded border border-gray-200 px-1.5 text-[11px] text-gray-600 hover:bg-gray-50"
                            >
                              빼기
                            </button>
                            {!isHome && (
                              <button
                                type="button"
                                onClick={() => setHome({ id: c.id, name: c.name })}
                                className="min-h-7 rounded border border-gray-200 px-1.5 text-[11px] text-gray-600 hover:bg-amber-50"
                              >
                                우리집으로
                              </button>
                            )}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.map((r) => (
                    <tr key={r.label}>
                      <th scope="row" className="sticky left-0 z-10 bg-gray-50 p-2 align-top text-[11px] font-medium text-gray-600">
                        {r.label}
                      </th>
                      {cols.map((c) => (
                        <td key={c.id} className={`p-2 align-top text-gray-800 ${home?.id === c.id ? "bg-amber-50/60" : ""}`}>
                          {r.render(c)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {missing > 0 && !loading && (
                <p className="p-3 text-[11px] text-gray-500">
                  {missing}개 단지는 선택한 평형·기간에 맞는 거래·매물이 없어 표시되지 않습니다. 평형을 &lsquo;대표 평형&rsquo;으로 바꿔 보세요.
                </p>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
