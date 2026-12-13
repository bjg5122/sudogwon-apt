"use client";

import { toPyeongType, walkMinutes } from "@/lib/format";
import { RECENT_N } from "@/lib/area";
import { parseRegions } from "@/lib/regions";
import RegionPicker from "./RegionPicker";
import { FILTER_GROUPS, filterIssues, groupActive, groupReset, type FilterIssue, type FilterState, type Region } from "./types";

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
  { label: `59㎡대 · ~${toPyeongType(60)}평형`, min: "", max: "60" },
  { label: `84㎡대 · ${toPyeongType(60)}~${toPyeongType(85)}평형`, min: "60", max: "85" },
  { label: `85~135㎡ · ${toPyeongType(85)}~${toPyeongType(135)}평형`, min: "85", max: "135" },
  { label: `135㎡~ · ${toPyeongType(135)}평형~`, min: "135", max: "" },
];
const AREA_84 = AREA_PRESETS[1];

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
  ...[500, 1000, 1500].map((m) => ({ label: `${m.toLocaleString("ko-KR")}m · 도보 ${walkMinutes(m)}분`, value: String(m) })),
];

const INPUT_CLS =
  "w-full rounded-md border px-2 py-1.5 text-base sm:text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300";

const MONTH_PRESETS = ["3", "6", "12", "24"];

function Section({
  title,
  hint,
  active,
  onReset,
  issues,
  onChange,
  children,
}: {
  title: string;
  hint?: string;
  active?: boolean;
  onReset?: () => void;
  issues?: FilterIssue[];
  onChange?: (patch: Partial<FilterState>) => void;
  children: React.ReactNode;
}) {
  return (
    <section className="border-b border-gray-100 px-4 py-4" aria-label={title}>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
          {title}
          {active && <span className="inline-block h-1.5 w-1.5 rounded-full bg-indigo-600" aria-label="적용됨" />}
        </h3>
        <div className="flex items-baseline gap-2">
          {hint && <span className="text-xs text-gray-500">{hint}</span>}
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
      {issues && issues.length > 0 && (
        <ul className="mt-2 space-y-1" role="alert">
          {issues.map((i) => (
            <li key={i.key + i.message} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-rose-50 px-2 py-1.5 text-xs text-rose-700">
              <span>{i.message}</span>
              {i.fix && onChange && (
                <button
                  type="button"
                  onClick={() => onChange(i.fix!)}
                  className="rounded border border-rose-200 bg-white px-1.5 py-0.5 font-medium text-rose-700 hover:bg-rose-100"
                >
                  {i.fixLabel}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-9 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs transition lg:min-h-0 ${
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
  label,
  min,
  max,
  unit,
  step,
  onMin,
  onMax,
  invalid,
  placeholderMin = "최소",
  placeholderMax = "최대",
}: {
  label: string;
  min: string;
  max: string;
  unit: string;
  step?: string;
  onMin: (v: string) => void;
  onMax: (v: string) => void;
  invalid?: { min?: boolean; max?: boolean };
  placeholderMin?: string;
  placeholderMax?: string;
}) {
  const cls = (bad?: boolean) => `${INPUT_CLS} ${bad ? "border-rose-400 bg-rose-50/40" : "border-gray-300 focus:border-indigo-500"}`;
  return (
    <div className="mt-2 flex items-center gap-1.5 text-sm text-gray-500">
      <input
        type="number"
        inputMode="decimal"
        step={step}
        value={min}
        placeholder={placeholderMin}
        aria-label={`${label} 최소 (${unit})`}
        aria-invalid={invalid?.min || undefined}
        onChange={(e) => onMin(e.target.value)}
        className={cls(invalid?.min)}
      />
      <span aria-hidden>~</span>
      <input
        type="number"
        inputMode="decimal"
        step={step}
        value={max}
        placeholder={placeholderMax}
        aria-label={`${label} 최대 (${unit})`}
        aria-invalid={invalid?.max || undefined}
        onChange={(e) => onMax(e.target.value)}
        className={cls(invalid?.max)}
      />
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
  const regionCount = parseRegions(f.regions).length;
  const issues = filterIssues(f);
  const sectionProps = (id: string) => ({ ...groups[id], issues: issues.filter((i) => i.group === id), onChange });
  const bad = (minKey: keyof FilterState, maxKey: keyof FilterState) => ({
    min: issues.some((i) => i.key === minKey),
    max: issues.some((i) => i.key === maxKey || (i.key === minKey && i.fix && maxKey in i.fix)),
  });
  const areaHint =
    f.areaMin || f.areaMax
      ? `약 ${f.areaMin ? toPyeongType(Number(f.areaMin)) : 0}~${f.areaMax ? `${toPyeongType(Number(f.areaMax))}` : "∞"}평형`
      : "전용면적 기준";

  const areaSet = f.areaMin !== "" || f.areaMax !== "";
  const mixedNote = !areaSet && (
    <p className="mt-2 flex flex-wrap items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
      평형 미선택: 단지별 대표 평형(84㎡ 근처) 가격으로 비교합니다.
      <button
        type="button"
        onClick={() => onChange({ areaMin: AREA_84.min, areaMax: AREA_84.max })}
        className="rounded border border-amber-300 bg-white px-1.5 py-0.5 font-medium hover:bg-amber-100"
      >
        84㎡대로 고정
      </button>
    </p>
  );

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
                {g.id === "region" && regionCount ? `지역 ${regionCount}곳${f.q ? " · 단지명" : ""}` : g.label}
                <span aria-hidden>×</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <Section title="지역" {...sectionProps("region")}>
        <RegionPicker value={f.regions} regions={regions} onChange={(v) => onChange({ regions: v })} />
        <div className="mt-2">
          <input
            type="search"
            placeholder="단지명 검색"
            aria-label="단지명 검색"
            value={f.q}
            onChange={(e) => onChange({ q: e.target.value })}
            className={`${INPUT_CLS} border-gray-300 focus:border-indigo-500`}
          />
        </div>
      </Section>

      <Section title="평형 (가격 기준)" hint={areaHint} {...sectionProps("area")}>
        <Presets presets={AREA_PRESETS} min={f.areaMin} max={f.areaMax} onPick={(r) => onChange({ areaMin: r.min, areaMax: r.max })} />
        <RangeInputs label="전용면적" invalid={bad("areaMin", "areaMax")} min={f.areaMin} max={f.areaMax} unit="㎡" onMin={(v) => onChange({ areaMin: v })} onMax={(v) => onChange({ areaMax: v })} />
        <p className="mt-1.5 text-[11px] leading-relaxed text-gray-500">
          가격·호가·괴리·정렬·가격 필터는 단지마다 <b className="font-semibold text-gray-700">대표 평형 하나</b>로 계산합니다. 대표
          평형은 {areaSet ? "이 범위 안에서" : "전체 평형 중"} 전용 84㎡에 가장 가까운 평형이고, 카드에 &lsquo;84㎡ 기준&rsquo;처럼
          표시됩니다. 평형은 전용률 75%를 가정한 공급면적 기준 대략값입니다.
        </p>
      </Section>

      <Section title="실거래가" hint="대표 평형 · 해제 거래 제외" {...sectionProps("trade")}>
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
          <Chip active={f.priceBasis === "recent"} onClick={() => onChange({ priceBasis: "recent" })}>
            최근 {RECENT_N}건 중위
          </Chip>
          <Chip active={f.priceBasis === "avg"} onClick={() => onChange({ priceBasis: "avg" })}>
            기간 평균
          </Chip>
        </div>
        <Presets presets={PRICE_PRESETS} min={f.priceMin} max={f.priceMax} onPick={(r) => onChange({ priceMin: r.min, priceMax: r.max })} />
        <RangeInputs label="실거래가" invalid={bad("priceMin", "priceMax")} min={f.priceMin} max={f.priceMax} unit="억" step="0.5" onMin={(v) => onChange({ priceMin: v })} onMax={(v) => onChange({ priceMax: v })} />
        {(f.priceMin || f.priceMax) && mixedNote}
      </Section>

      <Section title="호가 (매매 매물)" hint="대표 평형 매물 기준" {...sectionProps("ask")}>
        <Presets presets={PRICE_PRESETS} min={f.askMin} max={f.askMax} onPick={(r) => onChange({ askMin: r.min, askMax: r.max })} />
        <RangeInputs label="호가" invalid={bad("askMin", "askMax")} min={f.askMin} max={f.askMax} unit="억" step="0.5" onMin={(v) => onChange({ askMin: v })} onMax={(v) => onChange({ askMax: v })} />
        {(f.askMin || f.askMax) && mixedNote}
      </Section>

      <Section title="실거래 대비 호가 괴리" {...sectionProps("gap")}>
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
        <p className="mt-1.5 text-[11px] leading-relaxed text-gray-500">
          괴리 = 대표 평형 최저 호가 ÷ 같은 평형 최근 {RECENT_N}건 거래 중위가 − 1. 호가 범위·평형 조건이 함께 적용되며,
          이 항목을 초기화하면 괴리를 계산할 수 없는 단지(호가 또는 실거래 없음)도 다시 포함됩니다.
        </p>
      </Section>

      <Section title="세대수" {...sectionProps("households")}>
        <Presets presets={HOUSEHOLD_PRESETS} min={f.householdsMin} max={f.householdsMax} onPick={(r) => onChange({ householdsMin: r.min, householdsMax: r.max })} />
        <RangeInputs label="세대수" invalid={bad("householdsMin", "householdsMax")} min={f.householdsMin} max={f.householdsMax} unit="세대" onMin={(v) => onChange({ householdsMin: v })} onMax={(v) => onChange({ householdsMax: v })} />
      </Section>

      <Section title="준공연도" {...sectionProps("year")}>
        <Presets presets={YEAR_PRESETS} min={f.yearMin} max={f.yearMax} onPick={(r) => onChange({ yearMin: r.min, yearMax: r.max })} />
        <RangeInputs label="준공연도" invalid={bad("yearMin", "yearMax")} min={f.yearMin} max={f.yearMax} unit="년" placeholderMin="1970" placeholderMax={String(thisYear)} onMin={(v) => onChange({ yearMin: v })} onMax={(v) => onChange({ yearMax: v })} />
      </Section>

      <Section title="가장 가까운 지하철역까지" hint="직선거리" {...sectionProps("station")}>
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
            inputMode="numeric"
            step="100"
            value={f.stationMax}
            placeholder="직접 입력 (예: 800)"
            aria-label="가장 가까운 지하철역까지 최대 거리 (m)"
            aria-invalid={issues.some((i) => i.key === "stationMax") || undefined}
            onChange={(e) => onChange({ stationMax: e.target.value })}
            className={`${INPUT_CLS} ${issues.some((i) => i.key === "stationMax") ? "border-rose-400 bg-rose-50/40" : "border-gray-300 focus:border-indigo-500"}`}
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
