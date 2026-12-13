"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo } from "react";
import { CircleMarker, MapContainer, Marker, TileLayer, Tooltip, useMap } from "react-leaflet";
import { STATIONS } from "@/data/stations";
import { formatAskRange, formatGap, formatPrice, formatPriceShort, PPP_LEGEND, pppColor } from "@/lib/format";
import type { ComplexRow } from "./types";

type Props = {
  items: ComplexRow[];
  selectedId: number | null;
  showStations: boolean;
  onSelect: (id: number) => void;
  onOpenDetail: (id: number) => void;
};

// 타일 서버는 환경변수로 교체 가능 (기본: OpenStreetMap, 키 불필요)
const TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL || "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTRIBUTION =
  process.env.NEXT_PUBLIC_MAP_TILE_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function priceIcon(c: ComplexRow, selected: boolean) {
  const color = pppColor(c.avg_ppp);
  const label = c.latest_price != null ? formatPriceShort(c.latest_price) : "거래없음";
  return L.divIcon({
    className: `price-marker${selected ? " selected" : ""}`,
    html: `<div style="background:${color};border-top-color:${color}" title="${escapeHtml(c.name)}">${label}</div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function FitBounds({ items }: { items: ComplexRow[] }) {
  const map = useMap();
  const key = items
    .map((c) => c.id)
    .sort((a, b) => a - b)
    .join(",");
  useEffect(() => {
    const pts = items.filter((c) => c.lat != null && c.lng != null).map((c) => [c.lat!, c.lng!] as [number, number]);
    if (pts.length === 0) return;
    if (pts.length === 1) map.setView(pts[0], 15);
    else map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 15 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  return null;
}

function PanToSelected({ item }: { item: ComplexRow | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (!item || item.lat == null || item.lng == null) return;
    const ll = L.latLng(item.lat, item.lng);
    if (!map.getBounds().pad(-0.15).contains(ll)) map.panTo(ll);
  }, [item, map]);
  return null;
}

export default function ComplexMap({ items, selectedId, showStations, onSelect, onOpenDetail }: Props) {
  const mapped = useMemo(() => items.filter((c) => c.lat != null && c.lng != null), [items]);
  const selected = mapped.find((c) => c.id === selectedId);

  return (
    <div className="relative h-full w-full">
      <MapContainer center={[37.5326, 127.0246]} zoom={11} className="h-full w-full" preferCanvas>
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
        <FitBounds items={mapped} />
        <PanToSelected item={selected} />
        {showStations &&
          STATIONS.map((s) => (
            <CircleMarker
              key={s.name}
              center={[s.lat, s.lng]}
              radius={4}
              pathOptions={{ color: "#374151", weight: 1.5, fillColor: "#fff", fillOpacity: 1 }}
            >
              <Tooltip direction="top" offset={[0, -4]}>
                {s.name}역 · {s.lines.join(", ")}
              </Tooltip>
            </CircleMarker>
          ))}
        {mapped.map((c) => (
          <Marker
            key={c.id}
            position={[c.lat!, c.lng!]}
            icon={priceIcon(c, c.id === selectedId)}
            zIndexOffset={c.id === selectedId ? 1000 : 0}
            eventHandlers={{ click: () => onSelect(c.id), dblclick: () => onOpenDetail(c.id) }}
          >
            <Tooltip direction="top" offset={[0, -26]}>
              <div className="text-xs">
                <div className="font-bold">{c.name}</div>
                <div>
                  최근 {formatPrice(c.latest_price)}
                  {c.households ? ` · ${c.households.toLocaleString("ko-KR")}세대` : ""}
                  {c.build_year ? ` · ${c.build_year}년` : ""}
                </div>
                {c.listing_count > 0 && (
                  <div>
                    호가 {formatAskRange(c.ask_min, c.ask_max)} ({c.listing_count}건)
                    {c.ask_gap_pct != null ? ` · 실거래 대비 ${formatGap(c.ask_gap_pct)}` : ""}
                  </div>
                )}
              </div>
            </Tooltip>
          </Marker>
        ))}
      </MapContainer>
      <div className="pointer-events-none absolute bottom-6 left-3 z-[1000] rounded-md bg-white/95 p-2 text-[11px] shadow">
        <div className="mb-1 font-bold text-gray-700">전용 3.3㎡당 평균가</div>
        <div className="flex flex-col gap-0.5">
          {PPP_LEGEND.map((l) => (
            <div key={l.label} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} />
              <span className="text-gray-600">{l.label}</span>
            </div>
          ))}
        </div>
      </div>
      {items.length > mapped.length && (
        <div className="absolute top-3 left-1/2 z-[1000] -translate-x-1/2 rounded-full bg-white/95 px-3 py-1 text-xs text-gray-600 shadow">
          좌표가 없는 {items.length - mapped.length}개 단지는 지도에서 제외됨
        </div>
      )}
    </div>
  );
}
