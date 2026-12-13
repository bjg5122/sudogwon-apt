"use client";

import { useEffect, useRef } from "react";
import { formatArea, formatAskRange, formatDate, formatDistance, formatGap, formatPrice, gapClass, pppColor } from "@/lib/format";
import type { ComplexRow } from "./types";

type Props = {
  items: ComplexRow[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onOpenDetail: (id: number) => void;
};

export default function ComplexList({ items, selectedId, onSelect, onOpenDetail }: Props) {
  const refs = useRef(new Map<number, HTMLLIElement>());

  useEffect(() => {
    if (selectedId == null) return;
    refs.current.get(selectedId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedId]);

  if (items.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1 p-8 text-center text-sm text-gray-500">
        <p className="text-base font-medium text-gray-700">조건에 맞는 단지가 없습니다</p>
        <p>필터를 조금 넓혀 보세요.</p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-gray-100">
      {items.map((c) => {
        const selected = c.id === selectedId;
        const lines = c.station_lines?.split(",").slice(0, 2).join("·");
        return (
          <li
            key={c.id}
            ref={(el) => {
              if (el) refs.current.set(c.id, el);
              else refs.current.delete(c.id);
            }}
            onClick={() => onSelect(c.id)}
            onDoubleClick={() => onOpenDetail(c.id)}
            className={`cursor-pointer px-4 py-3 transition ${selected ? "bg-indigo-50" : "bg-white hover:bg-gray-50"}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: pppColor(c.avg_ppp) }} />
                  <h4 className="truncate font-bold text-gray-900">{c.name}</h4>
                </div>
                <p className="mt-0.5 truncate text-xs text-gray-500">
                  {c.sido.replace(/특별시|광역시/, "")} {c.sigungu} {c.dong}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-base font-bold text-indigo-700">{formatPrice(c.latest_price)}</div>
                <div className="text-[11px] text-gray-500">
                  {c.latest_date ? `${formatDate(c.latest_date)} · ${formatArea(c.latest_area)}` : "기간 내 거래 없음"}
                </div>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-gray-600">
              <Badge>{c.households ? `${c.households.toLocaleString("ko-KR")}세대` : "세대수 미상"}</Badge>
              <Badge>{c.build_year ? `${c.build_year}년 준공` : "준공연도 미상"}</Badge>
              {c.station_name && (
                <Badge>
                  {c.station_name}역{lines ? ` (${lines})` : ""} {formatDistance(c.station_distance_m)}
                </Badge>
              )}
            </div>
            {c.listing_count > 0 && (
              <div className="mt-1.5 flex items-center gap-1.5 text-[11px]">
                <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">호가</span>
                <span className="font-bold text-gray-800">{formatAskRange(c.ask_min, c.ask_max)}</span>
                <span className="text-gray-500">매물 {c.listing_count}건</span>
                {c.ask_gap_pct != null && (
                  <span className={gapClass(c.ask_gap_pct)} title="평형별 최저 호가 ÷ 같은 평형 최근 실거래 3건 평균 − 1">
                    실거래 대비 {formatGap(c.ask_gap_pct)}
                  </span>
                )}
              </div>
            )}
            {(c.trade_count > 0 || c.listing_count > 0) && (
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-gray-500">
                <span>
                  {c.trade_count > 0
                    ? `거래 ${c.trade_count}건 · 평균 ${formatPrice(c.avg_price)} · 범위 ${formatPrice(c.min_price)}~${formatPrice(c.max_price)}`
                    : "기간 내 거래 없음"}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenDetail(c.id);
                  }}
                  className="shrink-0 rounded px-1.5 py-0.5 text-indigo-600 hover:bg-indigo-100"
                >
                  상세 ›
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return <span className="rounded bg-gray-100 px-1.5 py-0.5">{children}</span>;
}
