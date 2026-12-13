import { computeBudget, DEFAULT_BUDGET_INPUT, type BudgetInput } from "./budget";
import { describeForModel, lookupComplexes } from "./complexLookup";
import { getDb } from "./db";
import { getMeta, getRegions } from "./query";
import { regionContains, serializeRegions, type RegionToken } from "./regions";

/** 대화 모델이 요청할 수 있는 서버 도구. 결과는 다시 모델에게 건네져 답의 근거가 됩니다. */
export const TOOL_DOCS = `도구 (action "tool"일 때 tools 배열로 요청. 여러 개를 한 번에 요청해도 된다)
- lookup_complex {"name": 단지 이름}: 단지 하나의 평형별 최근 12개월 실거래 요약, 층이 포함된 최근 거래, 호가. 이름이 조금 달라도 비슷한 후보를 찾는다.
- market_stats {"regions": [지역], "areaMin": ㎡, "areaMax": ㎡, "months": 개월}: 지역별 실거래 중위가·3.3㎡당 가격·거래 수와 월별 중위가 추이. 지역 시세, 오름세, 평균을 물을 때.
- budget_calc {"sale": 억, "existingLoan": 억, "cash": 억, "income": 만원(연소득), "loanOverride": 억, "ltv": %, "dsr": %, "rate": %, "years": 년, "regulatedCap": true|false}: 갈아타기 매수 가능 최대 가격 추정(매도 중개보수·취득세·매수 중개보수·이사비 반영). 아는 값만 넣는다. 매도가는 우리집 시세나 lookup_complex 결과로 추정할 수 있다.
- data_info {}: 앱에 있는 데이터 범위(지역, 거래 기간, 단지 수)와 빠진 데이터(좌표, 세대수, 호가). 데이터로 답할 수 없는 질문이면 먼저 확인한다.`;

export type ToolCall = { name?: string; args?: Record<string, unknown> };

const str = (v: unknown) => (v == null ? "" : String(v));
const eok = (manwon: number) => Math.round(manwon / 1000) / 10;

function normalizeName(s: string) {
  return s.replace(/\s+/g, "");
}

/** 모델이 준 지역명을 실제 데이터의 지역 토큰으로 맞춥니다. "강남"→강남구, "서울"→서울특별시 */
export function matchRegions(input: { sido?: string; sigungu?: string; dong?: string }[], rows = getRegions()) {
  const sidos = [...new Set(rows.map((r) => r.sido))];
  const tokens: RegionToken[] = [];
  const unmatched: string[] = [];
  for (const r of input) {
    const sidoIn = normalizeName(r.sido ?? "");
    const sigunguIn = normalizeName(r.sigungu ?? "");
    const dongIn = normalizeName(r.dong ?? "");
    const sido = sidos.find((s) => sidoIn && (s === sidoIn || s.startsWith(sidoIn.slice(0, 2))));
    const pool = rows.filter((x) => !sido || x.sido === sido);
    if (dongIn) {
      const hit = pool.find((x) => normalizeName(x.dong) === dongIn && (!sigunguIn || normalizeName(x.sigungu).startsWith(sigunguIn.replace(/구$/, ""))));
      if (hit) {
        tokens.push({ sido: hit.sido, sigungu: hit.sigungu, dong: hit.dong });
        continue;
      }
    }
    if (sigunguIn) {
      const exact = pool.find((x) => normalizeName(x.sigungu) === sigunguIn);
      const loose = exact ?? pool.find((x) => normalizeName(x.sigungu).startsWith(sigunguIn.replace(/(시|군|구)$/, "")));
      if (loose) tokens.push({ sido: loose.sido, sigungu: loose.sigungu });
      else unmatched.push([r.sido, r.sigungu, r.dong].filter(Boolean).join(" "));
      continue;
    }
    if (sido) tokens.push({ sido });
    else unmatched.push([r.sido, r.sigungu, r.dong].filter(Boolean).join(" "));
  }
  return { tokens, regions: serializeRegions(tokens), unmatched };
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function marketStats(args: Record<string, unknown>) {
  const months = Math.min(60, Math.max(1, Number(args.months) || 12));
  const since = new Date();
  since.setMonth(since.getMonth() - months);
  const areaMin = Number(args.areaMin) || 0;
  const areaMax = Number(args.areaMax) || 10000;
  const { tokens, unmatched } = Array.isArray(args.regions) ? matchRegions(args.regions as never) : { tokens: [], unmatched: [] };
  const rows = getDb()
    .prepare(
      `SELECT c.sido, c.sigungu, c.dong, t.deal_date AS date, t.price, t.area
       FROM trades t JOIN complexes c ON c.id = t.complex_id
       WHERE t.deal_date >= ? AND t.area >= ? AND t.area < ?`,
    )
    .all(since.toISOString().slice(0, 10), areaMin, areaMax) as { sido: string; sigungu: string; dong: string; date: string; price: number; area: number }[];
  const hit = tokens.length ? rows.filter((r) => tokens.some((t) => regionContains(t, r))) : rows;
  const bySigungu = new Map<string, typeof hit>();
  for (const r of hit) {
    const key = `${r.sido} ${r.sigungu}`;
    bySigungu.set(key, [...(bySigungu.get(key) ?? []), r]);
  }
  const byMonth = new Map<string, number[]>();
  for (const r of hit) byMonth.set(r.date.slice(0, 7), [...(byMonth.get(r.date.slice(0, 7)) ?? []), r.price]);
  const ppp = (rs: typeof hit) => median(rs.map((r) => r.price / (r.area / 3.3058)));
  return {
    조건: { 기간개월: months, 전용: `${areaMin}~${areaMax === 10000 ? "" : areaMax}㎡`, 지역: tokens.length ? tokens : "전체", 못찾은지역: unmatched },
    "전체(억)": { 거래: hit.length, 중위가: eok(median(hit.map((r) => r.price)) ?? 0), "3.3㎡당": eok(ppp(hit) ?? 0) },
    "지역별(억)": [...bySigungu]
      .map(([k, rs]) => ({ 지역: k, 거래: rs.length, 중위가: eok(median(rs.map((r) => r.price)) ?? 0), "3.3㎡당": eok(ppp(rs) ?? 0) }))
      .sort((a, b) => b.중위가 - a.중위가)
      .slice(0, 30),
    "월별 중위가(억)": [...byMonth]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([m, ps]) => ({ 월: m, 거래: ps.length, 중위가: eok(median(ps) ?? 0) })),
  };
}

function budgetCalc(args: Record<string, unknown>) {
  const input: BudgetInput = { ...DEFAULT_BUDGET_INPUT };
  for (const k of ["sale", "existingLoan", "cash", "income", "loanOverride", "ltv", "dsr", "rate", "years", "moving"] as const) {
    if (args[k] != null && args[k] !== "") input[k] = str(args[k]);
  }
  if (typeof args.regulatedCap === "boolean") input.regulatedCap = args.regulatedCap;
  const r = computeBudget(input);
  if (!r) return { 결과: "매도가나 현금이 없어 계산할 수 없음", 입력: input };
  return {
    입력: input,
    "결과(억)": {
      "매수 가능 최대가": eok(r.budget),
      "자기자본(매도 순수령+현금)": eok(r.equity),
      대출: eok(r.loan),
      "대출 한도 기준": r.loanLimitedBy,
      취득세: eok(r.acquisitionTax),
      "매수 중개보수": eok(r.buyFee),
      "매도 중개보수": eok(r.saleFee),
    },
    참고: "세율·대출 규제는 단순화한 추정치",
  };
}

function dataInfo() {
  const db = getDb();
  const one = <T>(sql: string) => db.prepare(sql).get() as T;
  const regions = getRegions();
  const bySido = new Map<string, Set<string>>();
  for (const r of regions) bySido.set(r.sido, (bySido.get(r.sido) ?? new Set()).add(r.sigungu));
  const range = one<{ a: string; b: string }>("SELECT MIN(deal_date) AS a, MAX(deal_date) AS b FROM trades");
  const c = one<{ n: number; hh: number; geo: number; year: number }>(
    "SELECT COUNT(*) AS n, SUM(households IS NOT NULL) AS hh, SUM(lat IS NOT NULL) AS geo, SUM(build_year IS NOT NULL) AS year FROM complexes",
  );
  const listings = one<{ n: number }>("SELECT COUNT(*) AS n FROM listings").n;
  return {
    출처: getMeta().source === "api" ? "국토교통부 실거래가(실데이터)" : "샘플 데이터",
    지역: [...bySido].map(([sido, s]) => `${sido} ${s.size}개 시군구`),
    거래기간: `${range.a} ~ ${range.b}`,
    단지수: c.n,
    거래수: one<{ n: number }>("SELECT COUNT(*) AS n FROM trades").n,
    "세대수 있는 단지": c.hh,
    "준공연도 있는 단지": c.year,
    "좌표 있는 단지": c.geo,
    호가매물: listings,
    한계: [
      c.geo === 0 ? "좌표가 없어 지도 표시와 역 거리 조건을 쓸 수 없음(카카오 키 필요)" : null,
      c.hh < c.n / 2 ? "세대수 데이터가 대부분 비어 있어 세대수 조건 결과가 적음" : null,
      listings === 0 ? "실제 호가(매물) 데이터 없음, 가격은 실거래가만" : null,
    ].filter(Boolean),
  };
}

export function runTool(call: ToolCall) {
  const args = call.args ?? {};
  switch (call.name) {
    case "lookup_complex":
      return { 후보: lookupComplexes(str(args.name)).map(describeForModel) };
    case "market_stats":
      return marketStats(args);
    case "budget_calc":
      return budgetCalc(args);
    case "data_info":
      return dataInfo();
    default:
      return { 오류: `알 수 없는 도구: ${call.name}` };
  }
}

export const TOOL_LABELS: Record<string, string> = {
  lookup_complex: "단지 시세 조회",
  market_stats: "지역 시세 통계",
  budget_calc: "예산 계산",
  data_info: "데이터 범위 확인",
};

/** 단지 이름 → 실제 단지(거래가 있는 후보 우선) */
export function resolveComplex(name: string) {
  const hit = lookupComplexes(name, 1)[0];
  return hit ? { id: hit.id, name: hit.name } : null;
}
