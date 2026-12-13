"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleMarker, MapContainer, Marker, Popup, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { STATIONS } from "@/data/stations";
import { budgetDiffLabel, formatAskRange, formatGap, formatPrice, formatPriceShort, formatType, PPP_LEGEND, pppColor } from "@/lib/format";
import type { ComplexRow } from "./types";

type Props = {
  items: ComplexRow[];
  selectedId: number | null;
  showStations: boolean;
  loading: boolean;
  onSelect: (id: number) => void;
  onOpenDetail: (id: number) => void;
  budget: number | null;
};

// 타일 서버는 환경변수로 교체 가능 (기본: OpenStreetMap, 키 불필요)
const TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL || "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTRIBUTION =
  process.env.NEXT_PUBLIC_MAP_TILE_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** 화면상 이 거리(px) 안에 모인 마커는 하나의 묶음으로 표시합니다. 이 줌 이상에서는 묶지 않습니다. */
const CLUSTER_RADIUS_PX = 56;
const CLUSTER_MAX_ZOOM = 15;

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function priceIcon(c: ComplexRow, selected: boolean, overBudget: boolean) {
  const color = pppColor(c.rep_ppp);
  const label = c.rep_price != null ? formatPriceShort(c.rep_price) : "거래없음";
  const type = c.rep_type != null ? `<small>${escapeHtml(formatType(c.rep_type))}</small>` : "";
  return L.divIcon({
    className: `price-marker${selected ? " selected" : ""}${overBudget ? " over-budget" : ""}`,
    html: `<div style="background:${color};border-top-color:${color}">${type}${escapeHtml(label)}</div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function median(values: number[]) {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

type Cluster = { key: string; lat: number; lng: number; members: ComplexRow[] };

function clusterIcon(cl: Cluster) {
  const n = cl.members.length;
  const size = n >= 30 ? 54 : n >= 10 ? 46 : 38;
  const med = median(cl.members.map((c) => c.rep_price).filter((v): v is number => v != null));
  return L.divIcon({
    className: "cluster-marker",
    html: `<div style="width:${size}px;height:${size}px"><b>${n}</b><span>${med != null ? formatPriceShort(med) : "-"}</span></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

/** 현재 줌에서 화면 거리 기준으로 단지를 묶습니다. 선택된 단지는 항상 따로 표시합니다. */
function useClusters(items: ComplexRow[], selectedId: number | null) {
  const map = useMap();
  const [version, setVersion] = useState(0);
  useMapEvents({ zoomend: () => setVersion((v) => v + 1), resize: () => setVersion((v) => v + 1) });
  return useMemo(() => {
    void version;
    const zoom = map.getZoom();
    const singles: ComplexRow[] = [];
    const clusters: Cluster[] = [];
    if (zoom >= CLUSTER_MAX_ZOOM) return { singles: items, clusters };
    const groups: { pt: L.Point; members: ComplexRow[] }[] = [];
    for (const c of items) {
      if (c.id === selectedId) {
        singles.push(c);
        continue;
      }
      const pt = map.project([c.lat!, c.lng!], zoom);
      const g = groups.find((g) => g.pt.distanceTo(pt) < CLUSTER_RADIUS_PX);
      if (g) g.members.push(c);
      else groups.push({ pt, members: [c] });
    }
    for (const g of groups) {
      if (g.members.length === 1) singles.push(g.members[0]);
      else {
        const lat = g.members.reduce((s, c) => s + c.lat!, 0) / g.members.length;
        const lng = g.members.reduce((s, c) => s + c.lng!, 0) / g.members.length;
        clusters.push({ key: g.members.map((c) => c.id).join("-"), lat, lng, members: g.members });
      }
    }
    return { singles, clusters };
  }, [items, selectedId, map, version]);
}

/** 자동 맞춤으로 생긴 이동은 "사용자가 지도를 움직였다"로 세지 않습니다. */
const autoMoving = new WeakSet<L.Map>();

function fitItems(map: L.Map, items: ComplexRow[]) {
  const pts = items.map((c) => [c.lat!, c.lng!] as [number, number]);
  if (pts.length === 0) return;
  autoMoving.add(map);
  // 이동이 없으면 moveend가 오지 않을 수 있어 시간으로도 해제합니다.
  setTimeout(() => autoMoving.delete(map), 800);
  if (pts.length === 1) map.setView(pts[0], 15);
  else map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 15 });
}

/**
 * 지도는 보기 전환 중에도 마운트된 채 숨겨질 수 있습니다. 컨테이너 크기가 바뀌면 invalidateSize로 타일을 다시 그리고,
 * 숨겨진 동안(크기 0) 바뀐 결과는 다시 보일 때 범위를 맞춥니다. 결과 집합(정렬 순서 무관)이 바뀔 때만 자동으로 맞춥니다.
 */
function MapSync({ items, onUserMove }: { items: ComplexRow[]; onUserMove: (moved: boolean) => void }) {
  const map = useMap();
  const key = items
    .map((c) => c.id)
    .sort((a, b) => a - b)
    .join(",");
  const fittedKey = useRef<string | null>(null);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  });

  const fitIfNeeded = useCallback(() => {
    const size = map.getSize();
    if (size.x === 0 || size.y === 0 || fittedKey.current === key || itemsRef.current.length === 0) return;
    fittedKey.current = key;
    fitItems(map, itemsRef.current);
    onUserMove(false);
  }, [map, key, onUserMove]);

  useEffect(() => {
    fitIfNeeded();
  }, [fitIfNeeded]);

  useEffect(() => {
    const el = map.getContainer();
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
      fitIfNeeded();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [map, fitIfNeeded]);

  useMapEvents({
    movestart: () => {
      if (!autoMoving.has(map)) onUserMove(true);
    },
    moveend: () => autoMoving.delete(map),
  });
  return null;
}

function PanToSelected({ item }: { item: ComplexRow | undefined }) {
  const map = useMap();
  useEffect(() => {
    if (!item) return;
    const ll = L.latLng(item.lat!, item.lng!);
    if (map.getSize().x > 0 && !map.getBounds().pad(-0.15).contains(ll)) map.panTo(ll);
  }, [item, map]);
  return null;
}

function FitAllButton({ items, visible, onDone }: { items: ComplexRow[]; visible: boolean; onDone: () => void }) {
  const map = useMap();
  if (!visible || items.length === 0) return null;
  return (
    <button
      type="button"
      onClick={() => {
        fitItems(map, items);
        onDone();
      }}
      className="absolute top-3 right-3 z-[1000] min-h-9 rounded-full border border-gray-300 bg-white px-3 text-xs font-medium text-gray-700 shadow hover:bg-gray-50"
    >
      결과 전체 보기
    </button>
  );
}

function ClusterMarker({ cl }: { cl: Cluster }) {
  const map = useMap();
  const zoomIn = () => {
    const b = L.latLngBounds(cl.members.map((c) => [c.lat!, c.lng!] as [number, number]));
    const target = Math.min(map.getBoundsZoom(b, false, L.point(60, 60)), CLUSTER_MAX_ZOOM);
    map.setView(b.getCenter(), Math.max(target, map.getZoom() + 1));
  };
  return (
    <Marker
      position={[cl.lat, cl.lng]}
      icon={clusterIcon(cl)}
      keyboard={false}
      title={`${cl.members.length}개 단지 묶음 — 눌러서 확대`}
      eventHandlers={{ click: zoomIn }}
    />
  );
}

function ComplexMarker({
  c,
  selected,
  budget,
  onSelect,
  onOpenDetail,
}: {
  c: ComplexRow;
  selected: boolean;
  budget: number | null;
  onSelect: (id: number) => void;
  onOpenDetail: (id: number) => void;
}) {
  const ref = useRef<L.Marker>(null);
  const popupBody = useRef<HTMLDivElement>(null);
  const viaKeyboard = useRef(false);
  const diff = budget != null && c.rep_price != null ? budgetDiffLabel(c.rep_price, budget) : null;
  const overBudget = diff?.over ?? false;
  const icon = useMemo(() => priceIcon(c, selected, overBudget), [c, selected, overBudget]);
  const priceText = c.rep_price != null ? `${formatType(c.rep_type)} ${formatPrice(c.rep_price)}` : "기간 내 거래 없음";
  useEffect(() => {
    const el = ref.current?.getElement();
    if (!el) return;
    el.setAttribute("aria-label", `${c.name}, ${priceText}`);
    el.setAttribute("aria-haspopup", "dialog");
  });
  useEffect(() => {
    const m = ref.current;
    if (selected && m && !m.isPopupOpen()) m.openPopup();
  }, [selected]);

  return (
    <Marker
      ref={ref}
      position={[c.lat!, c.lng!]}
      icon={icon}
      title={c.name}
      zIndexOffset={selected ? 1000 : 0}
      eventHandlers={{
        click: () => onSelect(c.id),
        popupopen: (e) => {
          e.target.closeTooltip();
          onSelect(c.id);
          if (viaKeyboard.current) {
            viaKeyboard.current = false;
            setTimeout(() => popupBody.current?.querySelector("button")?.focus(), 0);
          }
        },
        keydown: (e: L.LeafletKeyboardEvent) => {
          const key = e.originalEvent.key;
          if (key !== "Enter" && key !== " ") return;
          // keydown을 막아야 Leaflet의 keypress(Enter) 팝업 토글과 겹치지 않습니다.
          e.originalEvent.preventDefault();
          viaKeyboard.current = true;
          e.target.openPopup();
        },
      }}
    >
      <Tooltip direction="top" offset={[0, -26]}>
        <div className="text-xs">
          <div className="font-bold">{c.name}</div>
          <div>{priceText}</div>
        </div>
      </Tooltip>
      <Popup offset={[0, -22]} autoPanPadding={[24, 24]}>
        <div ref={popupBody} className="min-w-44 text-xs leading-relaxed">
          <div className="text-sm font-bold text-gray-900">{c.name}</div>
          <div className="text-gray-600">
            {priceText}
            {c.households ? ` · ${c.households.toLocaleString("ko-KR")}세대` : ""}
            {c.build_year ? ` · ${c.build_year}년` : ""}
          </div>
          {c.listing_count > 0 && (
            <div className="text-gray-600">
              호가 {formatAskRange(c.ask_min, c.ask_max)} ({c.listing_count}건)
              {c.ask_gap_pct != null ? ` · 실거래 대비 ${formatGap(c.ask_gap_pct)}` : ""}
            </div>
          )}
          {diff && <div className={`font-semibold ${diff.over ? "text-rose-700" : "text-emerald-700"}`}>예산 {diff.text}</div>}
          <button
            type="button"
            onClick={() => onOpenDetail(c.id)}
            className="mt-2 w-full rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            상세 보기
          </button>
        </div>
      </Popup>
    </Marker>
  );
}

function Markers({ items, selectedId, budget, onSelect, onOpenDetail }: Omit<Props, "showStations" | "loading">) {
  const { singles, clusters } = useClusters(items, selectedId);
  return (
    <>
      {clusters.map((cl) => (
        <ClusterMarker key={cl.key} cl={cl} />
      ))}
      {singles.map((c) => (
        <ComplexMarker key={c.id} c={c} selected={c.id === selectedId} budget={budget} onSelect={onSelect} onOpenDetail={onOpenDetail} />
      ))}
    </>
  );
}

export default function ComplexMap({ items, selectedId, showStations, loading, budget, onSelect, onOpenDetail }: Props) {
  const mapped = useMemo(() => items.filter((c) => c.lat != null && c.lng != null), [items]);
  const selected = mapped.find((c) => c.id === selectedId);
  const [userMoved, setUserMoved] = useState(false);
  const [legendOpen, setLegendOpen] = useState(() => window.matchMedia("(min-width: 768px)").matches);

  return (
    <div className="relative h-full w-full">
      <MapContainer center={[37.5326, 127.0246]} zoom={11} className="h-full w-full" preferCanvas>
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
        <MapSync items={mapped} onUserMove={setUserMoved} />
        <PanToSelected item={selected} />
        <FitAllButton items={mapped} visible={userMoved} onDone={() => setUserMoved(false)} />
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
        <Markers items={mapped} selectedId={selectedId} budget={budget} onSelect={onSelect} onOpenDetail={onOpenDetail} />
      </MapContainer>
      <details
        className="absolute bottom-6 left-3 z-[1000] max-w-[16rem] rounded-md bg-white/95 text-[11px] shadow"
        open={legendOpen}
        onToggle={(e) => setLegendOpen(e.currentTarget.open)}
      >
        <summary className="cursor-pointer px-2 py-1.5 font-bold text-gray-700">범례</summary>
        <div className="px-2 pb-2">
          <p className="mb-1 text-gray-600">
            숫자 = 대표 평형(작은 글씨) 최근 거래 중위가
            <br />색 = 대표 평형 전용 3.3㎡당 가격
            <br />원 = 가까운 단지 묶음(개수 · 가격 중앙값)
            {budget != null && (
              <>
                <br />
                흐린 마커 = 예산 초과
              </>
            )}
          </p>
          <div className="flex flex-col gap-0.5">
            {PPP_LEGEND.map((l) => (
              <div key={l.label} className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} />
                <span className="text-gray-700">{l.label}</span>
              </div>
            ))}
          </div>
        </div>
      </details>
      {!loading && items.length === 0 && (
        <div className="absolute inset-0 z-[1000] flex items-center justify-center bg-white/60">
          <p className="rounded-md bg-white px-4 py-2 text-sm text-gray-700 shadow">조건에 맞는 단지가 없습니다</p>
        </div>
      )}
      {items.length > mapped.length && (
        <div className="absolute top-3 left-1/2 z-[1000] -translate-x-1/2 rounded-full bg-white/95 px-3 py-1 text-xs text-gray-600 shadow">
          좌표가 없는 {items.length - mapped.length}개 단지는 지도에서 제외됨
        </div>
      )}
    </div>
  );
}
