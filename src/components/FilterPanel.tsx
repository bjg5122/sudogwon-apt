"use client";

import { useMemo } from "react";
import { toPyeong } from "@/lib/format";
import { FILTER_GROUPS, groupActive, groupReset, type FilterState, type Region } from "./types";

type Props = {
  filters: FilterState;
  regions: Region[];
  onChange: (patch: Partial<FilterState>) => void;
  onResetAll: () => void;
};

type Range = { label: string; min: string; max: string };

const PRICE_PRESETS: Range[] = [
  { label: "5억 이하", min: "", max: "5" },
  { label: "5~10억", min: "5", max: "10" },
  { label: "10~15억", min: "10", max: "15" },
  { label: "15~20억", min: "15", max: "20" },
  { label: "20억 이상", min: "20", max: "" },
];

const GAP_PRESETS: Range[] = [
  { label: "실거래 이하", min: "", max: "0" },
  { label: "+5% 이내", min: "", max: "5" },
  { label: "+10% 이상", min: "10", max: "" },
];

const AREA_PRESETS: Range[] = [
  { label: "~60㎡ (~25평형)", min: "", max: "60" },
  { label: "60~85㎡ (25~34평형)", min: "60", max: "85" },
  { label: "85~135㎡ (35~50평형)", min: "85", max: "135" },
  { label: "135㎡~ (50평형~)", min: "135", max: "" },
];

const HOUSEHOLD_PRESETS: Range[] = [
  { label: "300+", min: "300", max: "" },
  { label: "500+", min: "500", max: "" },
  { label: "1,000+", min: "1000", max: "" },
  { label: "2,000+", min: "2000", max: "" },
  { label: "5,000+", min: "5000", max: "" },
];

const thisYear = new Date().getFullYear();
const YEAR_PRESETS: Range[] = [
  { label: "5년 이내", min: String(thisYear - 5), max: "" },
  { label: "10년 이내", min: String(thisYear - 10), max: "" },
  { label: "20년 이내", min: String(thisYear - 20), max: "" },
  { label: "30년 이상", min: "", max: String(thisYear - 30) },
];

const STATION_PRESETS = [
  { label: "무관", value: "" },
  { label: "500m (도보 7분)", value: "500" },
  { label: "1km (도보 15분)", value: "1000" },
  { label: "1.5km", value: "1500" },
];

const MONTH_PRESETS = ["3", "6", "12", "24"];

function Section({
  title,
  hint,
  active,
  onReset,
  children,
}: {
  title: string;
  hint?: string;
  active?: boolean;
  onReset?: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="border-b border-gray-100 px-4 py-4">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
          {title}
          {active && <span className="inline-block h-1.5 w-1.5 rounded-full bg-indigo-600" aria-label="적용됨" />}
        </h3>
        <div className="flex items-baseline gap-2">
          {hint && <span className="text-xs text-gray-400">{hint}</span>}
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              disabled={!active}
              aria-label={`${title} 초기화`}
              className="rounded px-1.5 py-0.5 text-xs text-indigo-600 hover:bg-indigo-50 disabled:invisible"
            >
              초기화
            </button>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-xs transition ${
        active
          ? "border-indigo-600 bg-indigo-600 text-white"
          : "border-gray-200 bg-white text-gray-700 hover:border-indigo-300 hover:text-indigo-700"
      }`}
    >
      {children}
    </button>
  );
}

function RangeInputs({
  min,
  max,
  unit,
  step,
  onMin,
  onMax,
  placeholderMin = "최소",
  placeholderMax = "최대",
}: {
  min: string;
  max: string;
  unit: string;
  step?: string;
  onMin: (v: string) => void;
  onMax: (v: string) => void;
  placeholderMin?: string;
  placeholderMax?: string;
}) {
  const cls =
    "w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";
  return (
    <div className="mt-2 flex items-center gap-1.5 text-sm text-gray-500">
      <input type="number" inputMode="decimal" step={step} value={min} placeholder={placeholderMin} onChange={(e) => onMin(e.target.value)} className={cls} />
      <span>~</span>
      <input type="number" inputMode="decimal" step={step} value={max} placeholder={placeholderMax} onChange={(e) => onMax(e.target.value)} className={cls} />
      <span className="shrink-0">{unit}</span>
    </div>
  );
}

function Presets({
  presets,
  min,
  max,
  onPick,
}: {
  presets: Range[];
  min: string;
  max: string;
  onPick: (r: Range) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {presets.map((p) => {
        const active = p.min === min && p.max === max;
        return (
          <Chip key={p.label} active={active} onClick={() => onPick(active ? { ...p, min: "", max: "" } : p)}>
            {p.label}
          </Chip>
        );
      })}
    </div>
  );
}

export default function FilterPanel({ filters: f, regions, onChange, onResetAll }: Props) {
  const groups = Object.fromEntries(
    FILTER_GROUPS.map((g) => [g.id, { active: groupActive(f, g), onReset: () => onChange(groupReset(g)) }]),
  );
  const activeGroups = FILTER_GROUPS.filter((g) => groups[g.id].active);
  const sidos = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of regions) m.set(r.sido, (m.get(r.sido) ?? 0) + r.count);
    const order = ["서울특별시", "인천광역시", "경기도"];
    return [...m].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  }, [regions]);
  const sigungus = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of regions) if (!f.sido || r.sido === f.sido) m.set(r.sigungu, (m.get(r.sigungu) ?? 0) + r.count);
    return [...m];
  }, [regions, f.sido]);
  const dongs = useMemo(
    () => regions.filter((r) => r.sigungu === f.sigungu && (!f.sido || r.sido === f.sido)),
    [regions, f.sido, f.sigungu],
  );

  const select =
    "w-full rounded-md border border-gray-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-indigo-500 disabled:bg-gray-50 disabled:text-gray-400";
  const areaHint =
    f.areaMin || f.areaMax
      ? `전용 ${f.areaMin ? toPyeong(Number(f.areaMin)).toFixed(0) : "0"}~${f.areaMax ? toPyeong(Number(f.areaMax)).toFixed(0) : "∞"}평`
      : "전용면적 기준";

  return (
    <div className="text-gray-800">
      <div className="sticky top-0 z-10 border-b border-gray-100 bg-white/95 px-4 py-2.5 backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-gray-500">
            {activeGroups.length ? `적용된 필터 ${activeGroups.length}개` : "적용된 필터 없음"}
          </span>
          <button
            type="button"
            onClick={onResetAll}
            disabled={activeGroups.length === 0}
            className="rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:border-indigo-300 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            전체 초기화
          </button>
        </div>
        {activeGroups.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {activeGroups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={groups[g.id].onReset}
                aria-label={`${g.label} 필터 해제`}
                className="flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-700 hover:bg-indigo-100"
              >
                {g.label}
                <span aria-hidden>×</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <Section title="지역" {...groups.region}>
        <div className="grid grid-cols-1 gap-2">
          <select aria-label="시/도" className={select} value={f.sido} onChange={(e) => onChange({ sido: e.target.value, sigungu: "", dong: "" })}>
            <option value="">수도권 전체</option>
            {sidos.map(([name, count]) => (
              <option key={name} value={name}>
                {name} ({count})
              </option>
            ))}
          </select>
          <select aria-label="시/군/구" className={select} value={f.sigungu} onChange={(e) => onChange({ sigungu: e.target.value, dong: "" })}>
            <option value="">시/군/구 전체</option>
            {sigungus.map(([name, count]) => (
              <option key={name} value={name}>
                {name} ({count})
              </option>
            ))}
          </select>
          <select aria-label="읍/면/동" className={select} value={f.dong} disabled={!f.sigungu} onChange={(e) => onChange({ dong: e.target.value })}>
            <option value="">{f.sigungu ? "읍/면/동 전체" : "시/군/구를 먼저 선택"}</option>
            {dongs.map((r) => (
              <option key={r.dong} value={r.dong}>
                {r.dong} ({r.count})
              </option>
            ))}
          </select>
          <input
            type="search"
            placeholder="단지명 검색"
            value={f.q}
            onChange={(e) => onChange({ q: e.target.value })}
            className="w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm outline-none focus:border-indigo-500"
          />
        </div>
      </Section>

      <Section title="실거래가" hint="매매, 해제거래 제외" {...groups.trade}>
        <div className="mb-2 flex items-center gap-1.5 text-xs text-gray-500">
          <span className="w-14 shrink-0">최근</span>
          {MONTH_PRESETS.map((m) => (
            <Chip key={m} active={f.months === m} onClick={() => onChange({ months: m })}>
              {m}개월
            </Chip>
          ))}
        </div>
        <div className="mb-3 flex items-center gap-1.5 text-xs text-gray-500">
          <span className="w-14 shrink-0">가격 기준</span>
          <Chip active={f.priceBasis === "latest"} onClick={() => onChange({ priceBasis: "latest" })}>
            최근 거래가
          </Chip>
          <Chip active={f.priceBasis === "avg"} onClick={() => onChange({ priceBasis: "avg" })}>
            기간 평균
          </Chip>
        </div>
        <Presets presets={PRICE_PRESETS} min={f.priceMin} max={f.priceMax} onPick={(r) => onChange({ priceMin: r.min, priceMax: r.max })} />
        <RangeInputs min={f.priceMin} max={f.priceMax} unit="억" step="0.5" onMin={(v) => onChange({ priceMin: v })} onMax={(v) => onChange({ priceMax: v })} />
      </Section>

      <Section title="호가 (매매 매물)" hint="조건에 맞는 매물 기준" {...groups.ask}>
        <Presets presets={PRICE_PRESETS} min={f.askMin} max={f.askMax} onPick={(r) => onChange({ askMin: r.min, askMax: r.max })} />
        <RangeInputs min={f.askMin} max={f.askMax} unit="억" step="0.5" onMin={(v) => onChange({ askMin: v })} onMax={(v) => onChange({ askMax: v })} />
      </Section>

      <Section title="실거래 대비 호가 괴리" {...groups.gap}>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
          {GAP_PRESETS.map((p) => {
            const active = f.gapMin === p.min && f.gapMax === p.max;
            return (
              <Chip key={p.label} active={active} onClick={() => onChange(active ? { gapMin: "", gapMax: "" } : { gapMin: p.min, gapMax: p.max })}>
                {p.label}
              </Chip>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-gray-400">
          괴리 = 평형별 최저 호가 ÷ 같은 평형 최근 실거래 3건 평균 − 1. 호가 범위·평형 조건이 함께 적용되며,
          이 항목을 초기화하면 괴리를 계산할 수 없는 단지(호가 또는 실거래 없음)도 다시 포함됩니다.
        </p>
      </Section>

      <Section title="평형 / 전용면적" hint={areaHint} {...groups.area}>
        <Presets presets={AREA_PRESETS} min={f.areaMin} max={f.areaMax} onPick={(r) => onChange({ areaMin: r.min, areaMax: r.max })} />
        <RangeInputs min={f.areaMin} max={f.areaMax} unit="㎡" onMin={(v) => onChange({ areaMin: v })} onMax={(v) => onChange({ areaMax: v })} />
        <p className="mt-1.5 text-[11px] leading-relaxed text-gray-400">
          면적 조건을 주면 해당 면적 거래만으로 가격을 집계합니다. 평형은 공급면적 기준 대략값입니다.
        </p>
      </Section>

      <Section title="세대수" {...groups.households}>
        <Presets presets={HOUSEHOLD_PRESETS} min={f.householdsMin} max={f.householdsMax} onPick={(r) => onChange({ householdsMin: r.min, householdsMax: r.max })} />
        <RangeInputs min={f.householdsMin} max={f.householdsMax} unit="세대" onMin={(v) => onChange({ householdsMin: v })} onMax={(v) => onChange({ householdsMax: v })} />
      </Section>

      <Section title="준공연도" {...groups.year}>
        <Presets presets={YEAR_PRESETS} min={f.yearMin} max={f.yearMax} onPick={(r) => onChange({ yearMin: r.min, yearMax: r.max })} />
        <RangeInputs min={f.yearMin} max={f.yearMax} unit="년" placeholderMin="1970" placeholderMax={String(thisYear)} onMin={(v) => onChange({ yearMin: v })} onMax={(v) => onChange({ yearMax: v })} />
      </Section>

      <Section title="가장 가까운 지하철역까지" hint="직선거리" {...groups.station}>
        <div className="flex flex-wrap gap-1.5">
          {STATION_PRESETS.map((p) => (
            <Chip key={p.label} active={f.stationMax === p.value} onClick={() => onChange({ stationMax: p.value })}>
              {p.label}
            </Chip>
          ))}
        </div>
        <div className="mt-2 flex items-center gap-1.5 text-sm text-gray-500">
          <input
            type="number"
            value={f.stationMax}
            placeholder="직접 입력"
            onChange={(e) => onChange({ stationMax: e.target.value })}
            className="w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm outline-none focus:border-indigo-500"
          />
          <span className="shrink-0">m 이내</span>
        </div>
      </Section>

      <div className="px-4 py-4">
        <button
          type="button"
          onClick={onResetAll}
          className="w-full rounded-md border border-gray-200 bg-white py-2 text-sm text-gray-600 hover:bg-gray-50"
        >
          전체 초기화
        </button>
      </div>
    </div>
  );
}
