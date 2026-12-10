"use client";

import { useEffect, useRef } from "react";
import {
  budgetDiffLabel,
  formatAskRange,
  formatDate,
  formatDistance,
  formatGap,
  formatPrice,
  formatPriceShort,
  formatType,
  gapClass,
  priceBasisLabel,
} from "@/lib/format";
import type { ComplexRow } from "./types";

type Props = {
  ids: number[];
  items: ComplexRow[];
  loading: boolean;
  budget: number | null;
  priceBasis: "recent" | "avg";
  areaLabel: string;
  onRemove: (id: number) => void;
  onOpenDetail: (id: number) => void;
  onClose: () => void;
};

function Diff({ price, budget }: { price: number | null; budget: number | null }) {
  if (price == null || budget == null) return <span className="text-gray-400">-</span>;
  const { text, over } = budgetDiffLabel(price, budget);
  return <span className={`font-semibold ${over ? "text-rose-700" : "text-emerald-700"}`}>{text}</span>;
}

export default function CompareDrawer({ ids, items, loading, budget, priceBasis, areaLabel, onRemove, onOpenDetail, onClose }: Props) {
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, [onClose]);

  const byId = new Map(items.map((c) => [c.id, c]));
  const cols = ids.map((id) => byId.get(id)).filter((c): c is ComplexRow => c != null);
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
    ...(budget != null ? [{ label: "예산 대비", render: (c: ComplexRow) => <Diff price={c.rep_price} budget={budget} /> }] : []),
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
    ...(budget != null ? [{ label: "최저 호가 예산 대비", render: (c: ComplexRow) => <Diff price={c.ask_min} budget={budget} /> }] : []),
    { label: "실거래 대비 호가", render: (c) => <span className={`font-medium ${gapClass(c.ask_gap_pct)}`}>{formatGap(c.ask_gap_pct)}</span> },
    { label: "3.3㎡당", render: (c) => formatPrice(c.rep_ppp) },
    { label: "세대수", render: (c) => (c.households ? `${c.households.toLocaleString("ko-KR")}세대` : "-") },
    { label: "준공", render: (c) => (c.build_year ? `${c.build_year}년` : "-") },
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

  return (
    <div className="fixed inset-0 z-[2100] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="compare-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col rounded-t-xl bg-white shadow-xl sm:rounded-xl"
      >
        <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
          <div className="min-w-0">
            <h2 id="compare-title" className="text-base font-bold">
              단지 비교 <span className="text-sm font-normal text-gray-500">{ids.length}/3</span>
            </h2>
            <p className="truncate text-[11px] text-gray-500">가격은 단지별 기준 평형 · {areaLabel}</p>
          </div>
          <button
            ref={closeBtn}
            type="button"
            onClick={onClose}
            aria-label="비교 닫기"
            className="min-h-10 min-w-10 rounded-md text-lg text-gray-600 hover:bg-gray-100"
          >
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {loading && cols.length === 0 ? (
            <p className="p-8 text-center text-sm text-gray-500">불러오는 중…</p>
          ) : (
            <table className="w-full table-fixed border-collapse text-left text-xs">
              <colgroup>
                <col className="w-20 sm:w-28" />
                {cols.map((c) => (
                  <col key={c.id} className="w-[8.5rem] sm:w-auto" />
                ))}
              </colgroup>
              <thead className="sticky top-0 z-10 bg-white">
                <tr className="border-b border-gray-200">
                  <th className="sticky left-0 bg-white p-2" />
                  {cols.map((c) => (
                    <th key={c.id} scope="col" className="p-2 align-top">
                      <div className="font-bold text-gray-900 [word-break:keep-all]">{c.name}</div>
                      <div className="mt-1 flex gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenDetail(c.id)}
                          className="min-h-8 rounded border border-indigo-200 px-1.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50"
                        >
                          상세
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemove(c.id)}
                          aria-label={`${c.name} 비교에서 빼기`}
                          className="min-h-8 rounded border border-gray-200 px-1.5 text-[11px] text-gray-600 hover:bg-gray-50"
                        >
                          빼기
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((r) => (
                  <tr key={r.label}>
                    <th scope="row" className="sticky left-0 bg-gray-50 p-2 align-top text-[11px] font-medium text-gray-600">
                      {r.label}
                    </th>
                    {cols.map((c) => (
                      <td key={c.id} className="p-2 align-top text-gray-800">
                        {r.render(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {cols.length < ids.length && !loading && (
            <p className="p-3 text-[11px] text-gray-500">일부 단지는 현재 평형 조건에 맞는 거래·매물이 없어 표시되지 않습니다.</p>
          )}
        </div>
      </div>
    </div>
  );
}
