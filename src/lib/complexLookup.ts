import { getDb } from "./db";

/**
 * 대화 도우미용 단지 조회. 사람이 부르는 이름("등촌주공8단지")과 실거래 데이터의 이름("등촌7,8단지주공아파트")이
 * 다른 경우가 많아, 글자 묶음 유사도와 단지 번호 일치로 후보를 고릅니다.
 */

export type ComplexSummary = {
  id: number;
  name: string;
  region: string;
  households: number | null;
  buildYear: number | null;
  /** 전용면적별 최근 12개월 거래 요약(만원) */
  byArea: { area: number; deals: number; median: number; min: number; max: number; lastDate: string }[];
  /** 최근 거래 10건 */
  recent: { date: string; price: number; area: number; floor: number | null }[];
  listings: { area: number; askMin: number; askMax: number; count: number }[];
};

const strip = (s: string) =>
  s
    .replace(/\(.*?\)/g, "")
    .replace(/아파트|APT/gi, "")
    .replace(/[\s·.\-_]/g, "");
const letters = (s: string) => strip(s).replace(/[\d,]+/g, "").replace(/단지|차/g, "");
const numbers = (s: string) => new Set(strip(s).match(/\d+/g) ?? []);

function bigrams(s: string) {
  const out = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}

function similarity(query: string, name: string) {
  const a = bigrams(letters(query));
  const b = bigrams(letters(name));
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const g of a) if (b.has(g)) common++;
  let score = (2 * common) / (a.size + b.size);
  const qn = numbers(query);
  if (qn.size) {
    const nn = numbers(name);
    const hit = [...qn].every((n) => nn.has(n));
    score += hit ? 0.3 : nn.size ? -0.4 : -0.1;
  }
  return score;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

function summarize(id: number): ComplexSummary | null {
  const db = getDb();
  const c = db.prepare("SELECT id, name, sido, sigungu, dong, households, build_year FROM complexes WHERE id = ?").get(id) as
    | { id: number; name: string; sido: string; sigungu: string; dong: string; households: number | null; build_year: number | null }
    | undefined;
  if (!c) return null;
  const trades = db
    .prepare("SELECT deal_date AS date, price, area, floor FROM trades WHERE complex_id = ? ORDER BY deal_date DESC")
    .all(id) as { date: string; price: number; area: number; floor: number | null }[];
  const since = new Date();
  since.setMonth(since.getMonth() - 12);
  const cutoff = since.toISOString().slice(0, 10);
  const groups = new Map<number, typeof trades>();
  for (const t of trades) {
    if (t.date < cutoff) continue;
    const key = Math.round(t.area);
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const listings = db
    .prepare(
      "SELECT ROUND(area) AS area, MIN(asking_price) AS askMin, MAX(asking_price) AS askMax, COUNT(*) AS count FROM listings WHERE complex_id = ? GROUP BY ROUND(area)",
    )
    .all(id) as ComplexSummary["listings"];
  return {
    id: c.id,
    name: c.name,
    region: `${c.sido} ${c.sigungu} ${c.dong}`,
    households: c.households,
    buildYear: c.build_year,
    byArea: [...groups].map(([area, ts]) => ({
      area,
      deals: ts.length,
      median: median(ts.map((t) => t.price)),
      min: Math.min(...ts.map((t) => t.price)),
      max: Math.max(...ts.map((t) => t.price)),
      lastDate: ts[0].date,
    })),
    recent: trades.slice(0, 10),
    listings,
  };
}

/** 이름으로 단지를 찾아 거래가 있는 후보를 우선해 최대 3개 요약을 돌려줍니다. */
export function lookupComplexes(query: string, limit = 3): ComplexSummary[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT c.id, c.name, (SELECT COUNT(*) FROM trades t WHERE t.complex_id = c.id) AS n FROM complexes c")
    .all() as { id: number; name: string; n: number }[];
  return rows
    .map((r) => ({ ...r, score: similarity(query, r.name) }))
    .filter((r) => r.score >= 0.6)
    .sort((a, b) => b.score - a.score || b.n - a.n)
    .slice(0, limit * 2)
    .sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || b.score - a.score)
    .slice(0, limit)
    .map((r) => summarize(r.id))
    .filter((s): s is ComplexSummary => s != null);
}

export function summarizeComplex(id: number) {
  return summarize(id);
}

/** 모델에게 건넬 짧은 표현(가격은 억 단위) */
export function describeForModel(s: ComplexSummary) {
  const eok = (v: number) => Math.round(v / 1000) / 10;
  return {
    단지: s.name,
    위치: s.region,
    세대수: s.households,
    준공: s.buildYear,
    "평형별 최근12개월(억)": s.byArea.map((a) => ({ 전용: a.area, 거래: a.deals, 중위: eok(a.median), 최저: eok(a.min), 최고: eok(a.max), 최근: a.lastDate })),
    "최근 거래(억)": s.recent.map((t) => ({ 날짜: t.date, 가격: eok(t.price), 전용: t.area, 층: t.floor })),
    "호가(억)": s.listings.length ? s.listings.map((l) => ({ 전용: l.area, 최저: eok(l.askMin), 최고: eok(l.askMax), 매물: l.count })) : "호가 데이터 없음",
  };
}
