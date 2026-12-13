"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useHome } from "@/lib/compare";
import { formatArea, formatAskRange, formatDate, formatDistance, formatGap, formatPrice, formatPriceShort, gapClass } from "@/lib/format";

type Detail = {
  complex: {
    id: number;
    name: string;
    sido: string;
    sigungu: string;
    dong: string;
    address: string | null;
    road_address: string | null;
    households: number | null;
    buildings: number | null;
    build_year: number | null;
    approval_date: string | null;
    station_name: string | null;
    station_lines: string | null;
    station_distance_m: number | null;
    kapt_code: string | null;
  };
  trades: { deal_date: string; price: number; area: number; floor: number | null }[];
  byArea: { area: number; count: number; avg_price: number; latest_date: string }[];
  listings: { area: number; asking_price: number; floor: number | null; listed_date: string; source: string }[];
  askByArea: { area: number; count: number; min_ask: number; max_ask: number; recent_price: number | null; gap_pct: number | null }[];
};

function PriceChart({ trades }: { trades: Detail["trades"] }) {
  const W = 420;
  const H = 160;
  const P = { l: 44, r: 8, t: 8, b: 22 };
  if (trades.length < 2) return null;
  const times = trades.map((t) => new Date(t.deal_date).getTime());
  const prices = trades.map((t) => t.price);
  const [t0, t1] = [Math.min(...times), Math.max(...times)];
  const [p0, p1] = [Math.min(...prices) * 0.95, Math.max(...prices) * 1.05];
  const x = (t: number) => P.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - P.l - P.r);
  const y = (p: number) => P.t + (1 - (p - p0) / Math.max(1, p1 - p0)) * (H - P.t - P.b);
  const areas = [...new Set(trades.map((t) => Math.round(t.area)))].sort((a, b) => a - b);
  const palette = ["#4f46e5", "#16a34a", "#ea580c", "#0891b2", "#db2777", "#65a30d"];
  const ticks = [p0, (p0 + p1) / 2, p1];
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        {ticks.map((p) => (
          <g key={p}>
            <line x1={P.l} x2={W - P.r} y1={y(p)} y2={y(p)} stroke="#e5e7eb" />
            <text x={P.l - 4} y={y(p) + 3} textAnchor="end" fontSize="10" fill="#6b7280">
              {formatPriceShort(p)}
            </text>
          </g>
        ))}
        <text x={P.l} y={H - 6} fontSize="10" fill="#6b7280">
          {formatDate(new Date(t0).toISOString().slice(0, 10))}
        </text>
        <text x={W - P.r} y={H - 6} fontSize="10" fill="#6b7280" textAnchor="end">
          {formatDate(new Date(t1).toISOString().slice(0, 10))}
        </text>
        {trades.map((t, i) => (
          <circle
            key={i}
            cx={x(times[i])}
            cy={y(t.price)}
            r={3.2}
            fill={palette[areas.indexOf(Math.round(t.area)) % palette.length]}
            fillOpacity={0.8}
          >
            <title>{`${formatDate(t.deal_date)} ${formatArea(t.area, true)} ${formatPrice(t.price)}`}</title>
          </circle>
        ))}
      </svg>
      <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-gray-600">
        {areas.map((a, i) => (
          <span key={a} className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: palette[i % palette.length] }} />
            {formatArea(a, true)}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function ComplexDetail({
  id,
  onClose,
  favorite,
  onToggleFavorite,
}: {
  id: number;
  onClose: () => void;
  favorite: boolean;
  onToggleFavorite: () => void;
}) {
  const [data, setData] = useState<{ id: number; detail: Detail | null } | null>(null);
  const [copied, setCopied] = useState(false);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const { home, setHome } = useHome();

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/complexes/${id}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((detail: Detail | null) => setData({ id, detail }))
      .catch((e) => {
        if (e.name !== "AbortError") setData({ id, detail: null });
      });
    return () => ctrl.abort();
  }, [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const loaded = data?.id === id;
  const detail = loaded ? data.detail : null;
  const chronological = useMemo(() => (detail ? [...detail.trades].reverse() : []), [detail]);
  const c = detail?.complex;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("이 링크를 복사하세요", window.location.href);
    }
  };

  return (
    <div className="fixed inset-0 z-[2000] flex justify-end bg-black/30" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="complex-detail-title"
        className="h-full w-full max-w-md overflow-y-auto bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-gray-100 bg-white px-5 py-3">
          <h2 id="complex-detail-title" className="truncate text-lg font-bold">
            {c?.name ?? (loaded ? "단지 정보 없음" : "불러오는 중…")}
          </h2>
          <div className="flex shrink-0 items-center gap-1">
            {c && (
              <button
                type="button"
                onClick={onToggleFavorite}
                aria-pressed={favorite}
                aria-label={favorite ? "관심단지 해제" : "관심단지 저장"}
                className={`min-h-9 min-w-9 rounded-md border text-base ${
                  favorite ? "border-amber-300 bg-amber-50 text-amber-500" : "border-gray-200 text-gray-400 hover:text-amber-500"
                }`}
              >
                {favorite ? "★" : "☆"}
              </button>
            )}
            {c && (
              <button
                type="button"
                onClick={() => setHome(home?.id === c.id ? null : { id: c.id, name: c.name })}
                aria-pressed={home?.id === c.id}
                className={`min-h-9 rounded-md border px-2.5 text-xs whitespace-nowrap ${
                  home?.id === c.id ? "border-amber-300 bg-amber-50 font-semibold text-amber-800" : "border-gray-200 text-gray-700 hover:bg-amber-50"
                }`}
              >
                {home?.id === c.id ? "우리집 ✓" : "우리집으로 등록"}
              </button>
            )}
            {c && (
              <button
                type="button"
                onClick={copyLink}
                className="min-h-9 rounded-md border border-gray-200 px-2.5 text-xs text-gray-700 hover:bg-gray-50"
              >
                <span aria-live="polite">{copied ? "복사됨" : "링크 복사"}</span>
              </button>
            )}
            <button
              ref={closeBtn}
              type="button"
              onClick={onClose}
              className="min-h-9 min-w-9 rounded-md text-gray-600 hover:bg-gray-100"
              aria-label="상세 닫기"
            >
              ✕
            </button>
          </div>
        </div>
        {loaded && !detail && (
          <div className="px-5 py-10 text-center text-sm text-gray-600" role="alert">
            <p className="font-medium text-gray-800">단지 정보를 불러오지 못했습니다.</p>
            <p className="mt-1">링크가 잘못되었거나 데이터에서 삭제된 단지일 수 있습니다.</p>
          </div>
        )}
        {c && detail && (
          <div className="space-y-6 px-5 py-4 text-sm">
            <dl className="grid grid-cols-[88px_1fr] gap-y-1.5 text-gray-700">
              <dt className="text-gray-500">주소</dt>
              <dd>{c.road_address || c.address || `${c.sido} ${c.sigungu} ${c.dong}`}</dd>
              <dt className="text-gray-500">세대수</dt>
              <dd>
                {c.households ? `${c.households.toLocaleString("ko-KR")}세대` : "-"}
                {c.buildings ? ` · ${c.buildings}개동` : ""}
              </dd>
              <dt className="text-gray-500">준공</dt>
              <dd>{c.approval_date ? `${c.build_year}년 (사용승인 ${formatDate(c.approval_date)})` : c.build_year ? `${c.build_year}년` : "-"}</dd>
              <dt className="text-gray-500">가까운 역</dt>
              <dd>
                {c.station_name ? `${c.station_name}역 (${c.station_lines?.split(",").join(", ")}) · ${formatDistance(c.station_distance_m)}` : "-"}
              </dd>
              {c.kapt_code && (
                <>
                  <dt className="text-gray-500">K-apt 코드</dt>
                  <dd>{c.kapt_code}</dd>
                </>
              )}
            </dl>

            <section>
              <h3 className="mb-2 flex items-baseline justify-between font-bold">
                면적(타입)별 호가
                <span className="text-[11px] font-normal text-gray-500">
                  {detail.listings.some((l) => l.source === "sample") ? "샘플 호가 · " : ""}최근 실거래 = 동일 평형 최근 3건 평균
                </span>
              </h3>
              {detail.askByArea.length === 0 ? (
                <p className="text-xs text-gray-500">등록된 호가가 없습니다.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="text-gray-500">
                    <tr>
                      <th className="py-1 font-normal">전용면적</th>
                      <th className="py-1 font-normal">호가 범위</th>
                      <th className="py-1 font-normal">매물</th>
                      <th className="py-1 font-normal">최근 실거래</th>
                      <th className="py-1 text-right font-normal">괴리</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {detail.askByArea.map((a) => (
                      <tr key={a.area}>
                        <td className="py-1.5">{formatArea(a.area)}</td>
                        <td className="py-1.5 font-medium">{formatAskRange(a.min_ask, a.max_ask)}</td>
                        <td className="py-1.5">{a.count}</td>
                        <td className="py-1.5">{formatPrice(a.recent_price)}</td>
                        <td className={`py-1.5 text-right font-medium ${gapClass(a.gap_pct)}`}>{formatGap(a.gap_pct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section>
              <h3 className="mb-2 font-bold">거래가 추이</h3>
              <PriceChart trades={chronological} />
            </section>

            <section>
              <h3 className="mb-2 font-bold">면적별 최근 12개월</h3>
              <table className="w-full text-left text-xs">
                <thead className="text-gray-500">
                  <tr>
                    <th className="py-1 font-normal">전용면적</th>
                    <th className="py-1 font-normal">평균가</th>
                    <th className="py-1 font-normal">건수</th>
                    <th className="py-1 font-normal">최근 거래</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {detail.byArea.map((a) => (
                    <tr key={a.area}>
                      <td className="py-1.5">{formatArea(a.area)}</td>
                      <td className="py-1.5 font-medium">{formatPrice(a.avg_price)}</td>
                      <td className="py-1.5">{a.count}</td>
                      <td className="py-1.5">{formatDate(a.latest_date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section>
              <h3 className="mb-2 font-bold">실거래 내역</h3>
              <table className="w-full text-left text-xs">
                <thead className="text-gray-500">
                  <tr>
                    <th className="py-1 font-normal">계약일</th>
                    <th className="py-1 font-normal">전용면적</th>
                    <th className="py-1 font-normal">층</th>
                    <th className="py-1 text-right font-normal">거래가</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {detail.trades.slice(0, 50).map((t, i) => (
                    <tr key={i}>
                      <td className="py-1.5">{formatDate(t.deal_date)}</td>
                      <td className="py-1.5">{formatArea(t.area)}</td>
                      <td className="py-1.5">{t.floor ?? "-"}</td>
                      <td className="py-1.5 text-right font-medium">{formatPrice(t.price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}
