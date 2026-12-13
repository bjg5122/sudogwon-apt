"use client";

import { useEffect, useRef } from "react";
import { formatArea, formatAskRange, formatDate, formatDistance, formatGap, formatPrice, gapClass, pppColor } from "@/lib/format";
import type { ComplexRow } from "./types";

type Props = {
  items: ComplexRow[];
  selectedId: number | null;
  /** 첫 결과를 기다리는 중 (이전 결과 없음) */
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  /** 0건일 때 보여줄 안내 (조건별 완화 버튼 등) */
  empty: React.ReactNode;
  /** 지도가 함께 보이면 첫 클릭은 선택(지도 동기화), 다시 클릭하면 상세. 지도가 없으면 바로 상세. */
  mapVisible: boolean;
  onSelect: (id: number) => void;
  onOpenDetail: (id: number) => void;
};

export default function ComplexList({ items, selectedId, loading, error, onRetry, empty, mapVisible, onSelect, onOpenDetail }: Props) {
  const refs = useRef(new Map<number, HTMLLIElement>());

  useEffect(() => {
    if (selectedId == null) return;
    const el = refs.current.get(selectedId);
    if (!el) return;
    const box = el.getBoundingClientRect();
    const parent = el.closest("section")?.getBoundingClientRect();
    if (parent && box.top >= parent.top && box.bottom <= parent.bottom) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [selectedId]);

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm text-gray-600" role="alert">
        <p className="text-base font-medium text-gray-800">데이터를 불러오지 못했습니다</p>
        <p>잠시 후 다시 시도해 주세요.</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 min-h-10 rounded-md bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          다시 시도
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <ul aria-busy="true" aria-label="단지 목록 불러오는 중" className="divide-y divide-gray-100">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="animate-pulse px-4 py-3">
            <div className="flex justify-between gap-3">
              <div className="space-y-1.5">
                <div className="h-4 w-40 rounded bg-gray-200" />
                <div className="h-3 w-24 rounded bg-gray-100" />
              </div>
              <div className="h-5 w-20 rounded bg-gray-200" />
            </div>
            <div className="mt-3 flex gap-1.5">
              <div className="h-4 w-16 rounded bg-gray-100" />
              <div className="h-4 w-16 rounded bg-gray-100" />
              <div className="h-4 w-28 rounded bg-gray-100" />
            </div>
          </li>
        ))}
      </ul>
    );
  }

  if (items.length === 0) return <>{empty}</>;

  const activate = (id: number) => {
    if (!mapVisible || id === selectedId) onOpenDetail(id);
    else onSelect(id);
  };

  return (
    <ul className="divide-y divide-gray-100" aria-label="단지 목록">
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
            onClick={() => activate(c.id)}
            className={`cursor-pointer border-l-4 px-4 py-3 transition ${
              selected ? "border-indigo-600 bg-indigo-50" : "border-transparent bg-white hover:bg-gray-50"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: pppColor(c.avg_ppp) }} aria-hidden />
                  <button
                    type="button"
                    aria-pressed={mapVisible ? selected : undefined}
                    aria-label={mapVisible ? `${c.name} 지도에서 선택${selected ? " (다시 누르면 상세)" : ""}` : `${c.name} 상세 보기`}
                    className="truncate rounded text-left font-bold text-gray-900"
                  >
                    {c.name}
                  </button>
                </h3>
                <p className="mt-0.5 truncate text-xs text-gray-500">
                  {c.sido.replace(/특별시|광역시/, "")} {c.sigungu} {c.dong}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-base font-bold text-indigo-700">{formatPrice(c.latest_price)}</div>
                <div className="text-[11px] text-gray-500">
                  {c.latest_date ? (
                    <>
                      {formatDate(c.latest_date)}
                      <span className="hidden sm:inline"> · </span>
                      <br className="sm:hidden" />
                      {formatArea(c.latest_area, true)}
                    </>
                  ) : (
                    "기간 내 거래 없음"
                  )}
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
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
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
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-gray-500">
              <span className="min-w-0">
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
                aria-label={`${c.name} 상세 보기`}
                className={`min-h-9 shrink-0 rounded-md border px-2.5 text-xs font-medium ${
                  selected
                    ? "border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700"
                    : "border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50"
                }`}
              >
                상세 보기
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return <span className="rounded bg-gray-100 px-1.5 py-0.5">{children}</span>;
}
