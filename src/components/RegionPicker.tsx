"use client";

import { useMemo, useState } from "react";
import { parseRegions, regionContains, regionKey, regionLabel, serializeRegions, toggleRegion, type RegionToken } from "@/lib/regions";
import type { Region } from "./types";

const SIDO_ORDER = ["서울특별시", "인천광역시", "경기도"];
const short = (sido: string) => sido.replace(/특별시|광역시/, "");

type Sigungu = { sido: string; sigungu: string; count: number; dongs: { dong: string; count: number }[] };

export default function RegionPicker({
  value,
  regions,
  onChange,
}: {
  value: string;
  regions: Region[];
  onChange: (value: string) => void;
}) {
  const [scope, setScope] = useState("");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const selected = useMemo(() => parseRegions(value), [value]);

  const sidos = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of regions) m.set(r.sido, (m.get(r.sido) ?? 0) + r.count);
    return [...m].sort((a, b) => SIDO_ORDER.indexOf(a[0]) - SIDO_ORDER.indexOf(b[0]));
  }, [regions]);

  const sigungus = useMemo(() => {
    const m = new Map<string, Sigungu>();
    for (const r of regions) {
      const key = `${r.sido}|${r.sigungu}`;
      const g = m.get(key) ?? { sido: r.sido, sigungu: r.sigungu, count: 0, dongs: [] };
      g.count += r.count;
      g.dongs.push({ dong: r.dong, count: r.count });
      m.set(key, g);
    }
    return [...m.values()].sort(
      (a, b) => SIDO_ORDER.indexOf(a.sido) - SIDO_ORDER.indexOf(b.sido) || a.sigungu.localeCompare(b.sigungu, "ko"),
    );
  }, [regions]);

  const q = search.trim().replace(/\s+/g, "");
  const visible = sigungus.filter((g) => {
    if (scope && g.sido !== scope) return false;
    if (!q) return true;
    return (g.sido + g.sigungu).replace(/\s+/g, "").includes(q) || g.dongs.some((d) => d.dong.includes(q));
  });

  const isSelected = (t: RegionToken) => selected.some((x) => regionKey(x) === regionKey(t));
  const isCovered = (t: RegionToken) => selected.some((x) => regionKey(x) !== regionKey(t) && regionContains(x, t));
  const toggle = (t: RegionToken) => onChange(serializeRegions(toggleRegion(selected, t)));
  const remove = (t: RegionToken) => onChange(serializeRegions(selected.filter((x) => regionKey(x) !== regionKey(t))));

  const tab = (active: boolean) =>
    `rounded-md px-2 py-1 text-xs ${active ? "bg-indigo-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`;

  return (
    <div>
      {selected.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5" aria-label="선택한 지역">
          {selected.map((t) => (
            <button
              key={regionKey(t)}
              type="button"
              onClick={() => remove(t)}
              aria-label={`${regionLabel(t)} 선택 해제`}
              className="flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700 hover:bg-indigo-100"
            >
              {regionLabel(t)}
              <span aria-hidden>×</span>
            </button>
          ))}
        </div>
      )}

      <div className="mb-2 flex flex-wrap gap-1">
        <button type="button" className={tab(scope === "")} onClick={() => setScope("")}>
          수도권 전체
        </button>
        {sidos.map(([sido]) => (
          <button key={sido} type="button" className={tab(scope === sido)} onClick={() => setScope(sido)}>
            {short(sido)}
          </button>
        ))}
      </div>

      <input
        type="search"
        placeholder="구/시/동 이름 검색 (예: 강서, 분당)"
        aria-label="지역 검색"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="mb-1.5 w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm outline-none focus:border-indigo-500"
      />

      <div className="max-h-60 overflow-y-auto rounded-md border border-gray-100">
        {scope && !q && (
          <Row
            label={`${short(scope)} 전체`}
            count={sidos.find(([s]) => s === scope)?.[1] ?? 0}
            checked={isSelected({ sido: scope })}
            onToggle={() => toggle({ sido: scope })}
            bold
          />
        )}
        {visible.length === 0 && <p className="px-2 py-3 text-center text-xs text-gray-400">검색 결과가 없습니다</p>}
        {visible.map((g) => {
          const t = { sido: g.sido, sigungu: g.sigungu };
          const key = regionKey(t);
          const covered = isCovered(t);
          const dongMatches = q ? g.dongs.filter((d) => d.dong.includes(q)) : g.dongs;
          const open = expanded === key || (q !== "" && !(g.sido + g.sigungu).replace(/\s+/g, "").includes(q));
          return (
            <div key={key} className="border-b border-gray-50 last:border-0">
              <Row
                label={g.sigungu}
                sub={scope ? undefined : short(g.sido)}
                count={g.count}
                checked={covered || isSelected(t)}
                disabled={covered}
                onToggle={() => toggle(t)}
                onExpand={g.dongs.length > 1 ? () => setExpanded(open ? null : key) : undefined}
                expanded={open}
              />
              {open && (
                <div className="bg-gray-50/60 pb-1 pl-5">
                  {dongMatches.map((d) => {
                    const dt = { ...t, dong: d.dong };
                    const dc = isCovered(dt);
                    return (
                      <Row
                        key={d.dong}
                        label={d.dong}
                        count={d.count}
                        checked={dc || isSelected(dt)}
                        disabled={dc}
                        onToggle={() => toggle(dt)}
                        small
                      />
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Row({
  label,
  sub,
  count,
  checked,
  disabled,
  onToggle,
  onExpand,
  expanded,
  bold,
  small,
}: {
  label: string;
  sub?: string;
  count: number;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
  onExpand?: () => void;
  expanded?: boolean;
  bold?: boolean;
  small?: boolean;
}) {
  return (
    <div className={`flex items-center gap-2 px-2 ${small ? "py-1 text-xs" : "py-1.5 text-sm"} hover:bg-indigo-50/50`}>
      <label className={`flex min-w-0 flex-1 items-center gap-2 ${disabled ? "text-gray-400" : "cursor-pointer"}`}>
        <input type="checkbox" checked={checked} disabled={disabled} onChange={onToggle} className="accent-indigo-600" />
        <span className={`truncate ${bold ? "font-bold" : ""}`}>{label}</span>
        {sub && <span className="shrink-0 text-[11px] text-gray-400">{sub}</span>}
        <span className="ml-auto shrink-0 text-[11px] text-gray-400">{count}</span>
      </label>
      {onExpand && (
        <button
          type="button"
          onClick={onExpand}
          aria-label={`${label} 동 ${expanded ? "접기" : "펼치기"}`}
          className="shrink-0 rounded px-1 text-[11px] text-gray-500 hover:bg-gray-200"
        >
          동 {expanded ? "▴" : "▾"}
        </button>
      )}
    </div>
  );
}
