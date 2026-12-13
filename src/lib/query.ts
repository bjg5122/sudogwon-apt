import { RECENT_N, TARGET_AREA } from "./area";
import { getDb } from "./db";
import { legacyRegion, parseRegions, type RegionToken } from "./regions";

export type SortKey =
  | "price_desc"
  | "price_asc"
  | "ppp_desc"
  | "ask_asc"
  | "ask_desc"
  | "gap_asc"
  | "households_desc"
  | "year_desc"
  | "station_asc"
  | "trades_desc";

export type Filters = {
  regions: RegionToken[];
  q?: string;
  /** 지정하면 이 단지들만 (관심단지·비교용). 빈 배열이면 0건. */
  ids?: number[];
  months: number;
  priceBasis: "recent" | "avg";
  priceMin?: number;
  priceMax?: number;
  areaMin?: number;
  areaMax?: number;
  askMin?: number; // 만원
  askMax?: number;
  gapMin?: number; // %
  gapMax?: number;
  householdsMin?: number;
  householdsMax?: number;
  yearMin?: number;
  yearMax?: number;
  stationMax?: number;
  sort: SortKey;
  limit: number;
};

export type ComplexRow = {
  id: number;
  name: string;
  sido: string;
  sigungu: string;
  dong: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  households: number | null;
  buildings: number | null;
  build_year: number | null;
  station_name: string | null;
  station_lines: string | null;
  station_distance_m: number | null;
  /** 기간·평형 조건 안의 전체 거래 수 (모든 평형) */
  trade_count: number;
  /** 대표 평형: 전용면적 정수부(84.97㎡ → 84). 가격·호가·괴리·정렬·가격 필터가 모두 이 평형 기준입니다. */
  rep_type: number | null;
  rep_area: number | null;
  /** 대표 평형 가격: 최근 RECENT_N건 중위가(priceBasis=recent) 또는 기간 평균(avg) */
  rep_price: number | null;
  rep_price_n: number;
  rep_trade_n: number;
  rep_last_date: string | null;
  rep_ppp: number | null;
  /** 대표 평형 매물 (호가 조건에 맞는 매물만) */
  listing_count: number;
  ask_min: number | null;
  ask_max: number | null;
  /** 대표 평형 최저 호가 ÷ 대표 평형 최근 RECENT_N건 중위가 − 1, % */
  ask_gap_pct: number | null;
  /** 조건 안의 모든 평형 요약 (면적 오름차순) */
  types: AreaType[];
};

export type AreaType = {
  t: number;
  area: number;
  trade_n: number;
  price: number | null;
  last_date: string | null;
  ask_n: number;
  ask_min: number | null;
  ask_max: number | null;
};

const SORT_SQL: Record<SortKey, string> = {
  price_desc: "rep.rep_price DESC NULLS LAST",
  price_asc: "rep.rep_price ASC NULLS LAST",
  ppp_desc: "rep.rep_ppp DESC NULLS LAST",
  ask_asc: "rep.ask_min ASC NULLS LAST",
  ask_desc: "rep.ask_max DESC NULLS LAST",
  gap_asc: "rep.ask_gap_pct ASC NULLS LAST",
  households_desc: "c.households DESC NULLS LAST",
  year_desc: "c.build_year DESC NULLS LAST",
  station_asc: "c.station_distance_m ASC NULLS LAST",
  trades_desc: "trade_count DESC",
};

const num = (v: string | null) => {
  if (v == null || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

export function parseFilters(sp: URLSearchParams): Filters {
  const sort = (sp.get("sort") ?? "price_desc") as SortKey;
  return {
    regions: sp.has("regions")
      ? parseRegions(sp.get("regions"))
      : legacyRegion(sp.get("sido"), sp.get("sigungu"), sp.get("dong")),
    q: sp.get("q")?.trim() || undefined,
    ids: sp.has("ids")
      ? (sp.get("ids") ?? "")
          .split(",")
          .map(Number)
          .filter((n) => Number.isInteger(n) && n > 0)
          .slice(0, 500)
      : undefined,
    months: Math.min(Math.max(num(sp.get("months")) ?? 12, 1), 60),
    priceBasis: sp.get("priceBasis") === "avg" ? "avg" : "recent",
    priceMin: num(sp.get("priceMin")),
    priceMax: num(sp.get("priceMax")),
    areaMin: num(sp.get("areaMin")),
    areaMax: num(sp.get("areaMax")),
    askMin: num(sp.get("askMin")),
    askMax: num(sp.get("askMax")),
    gapMin: num(sp.get("gapMin")),
    gapMax: num(sp.get("gapMax")),
    householdsMin: num(sp.get("householdsMin")),
    householdsMax: num(sp.get("householdsMax")),
    yearMin: num(sp.get("yearMin")),
    yearMax: num(sp.get("yearMax")),
    stationMax: num(sp.get("stationMax")),
    sort: sort in SORT_SQL ? sort : "price_desc",
    limit: Math.min(num(sp.get("limit")) ?? 3000, 10000),
  };
}

function sinceDate(months: number) {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return d.toISOString().slice(0, 10);
}

export function searchComplexes(f: Filters) {
  const db = getDb();
  const params: Record<string, string | number> = { since: sinceDate(f.months), limit: f.limit };
  const tradeWhere = ["deal_date >= @since"];
  const listingWhere = ["1 = 1"];
  if (f.areaMin != null) {
    tradeWhere.push("area >= @areaMin");
    listingWhere.push("area >= @areaMin");
    params.areaMin = f.areaMin;
  }
  if (f.areaMax != null) {
    tradeWhere.push("area <= @areaMax");
    listingWhere.push("area <= @areaMax");
    params.areaMax = f.areaMax;
  }
  // 호가 범위는 "이 가격대 매물이 있는 단지"로 해석하고, 표시되는 호가 범위·괴리도 조건에 맞는 매물로 집계합니다.
  if (f.askMin != null) {
    listingWhere.push("asking_price >= @askMin");
    params.askMin = f.askMin;
  }
  if (f.askMax != null) {
    listingWhere.push("asking_price <= @askMax");
    params.askMax = f.askMax;
  }

  // 평형 범위가 있으면 그 안에서 84㎡에 가장 가까운 평형을, 없으면 전체 평형 중 84㎡에 가장 가까운 평형을 대표로 씁니다.
  params.target = Math.min(Math.max(TARGET_AREA, f.areaMin ?? -Infinity), f.areaMax ?? Infinity);
  params.n = RECENT_N;
  const typePrice = f.priceBasis === "avg" ? "tt.avg_price" : "tt.median_price";

  const where: string[] = [];
  const add = (sql: string, key: string, value: string | number | undefined) => {
    if (value == null) return;
    where.push(sql);
    params[key] = value;
  };
  if (f.ids) where.push(f.ids.length ? `c.id IN (${f.ids.join(",")})` : "0 = 1");
  if (f.regions.length) {
    const ors = f.regions.map((r, i) => {
      const parts = [`c.sido = @r${i}_sido`];
      params[`r${i}_sido`] = r.sido;
      if (r.sigungu) {
        parts.push(`c.sigungu = @r${i}_sigungu`);
        params[`r${i}_sigungu`] = r.sigungu;
      }
      if (r.dong) {
        parts.push(`c.dong = @r${i}_dong`);
        params[`r${i}_dong`] = r.dong;
      }
      return `(${parts.join(" AND ")})`;
    });
    where.push(`(${ors.join(" OR ")})`);
  }
  add("c.name LIKE @q", "q", f.q ? `%${f.q}%` : undefined);
  add("c.households >= @householdsMin", "householdsMin", f.householdsMin);
  add("c.households <= @householdsMax", "householdsMax", f.householdsMax);
  add("c.build_year >= @yearMin", "yearMin", f.yearMin);
  add("c.build_year <= @yearMax", "yearMax", f.yearMax);
  add("c.station_distance_m <= @stationMax", "stationMax", f.stationMax);
  add("rep.rep_price >= @priceMin", "priceMin", f.priceMin);
  add("rep.rep_price <= @priceMax", "priceMax", f.priceMax);
  add("rep.ask_gap_pct >= @gapMin", "gapMin", f.gapMin);
  add("rep.ask_gap_pct <= @gapMax", "gapMax", f.gapMax);
  if (f.askMin != null || f.askMax != null) where.push("rep.ask_n > 0");
  if (f.areaMin != null || f.areaMax != null) where.push("rep.complex_id IS NOT NULL");

  // 평형 = 전용면적 정수부. 84.97㎡와 84.43㎡는 같은 "84㎡" 타입입니다.
  const sql = `
    WITH f AS (
      SELECT id, complex_id, deal_date, price, area FROM trades WHERE ${tradeWhere.join(" AND ")}
    ),
    agg AS (SELECT complex_id, COUNT(*) AS trade_count FROM f GROUP BY complex_id),
    tr AS (
      SELECT complex_id, CAST(area AS INTEGER) AS t, area, price, deal_date,
        ROW_NUMBER() OVER (PARTITION BY complex_id, CAST(area AS INTEGER) ORDER BY deal_date DESC, id DESC) AS rn,
        COUNT(*) OVER (PARTITION BY complex_id, CAST(area AS INTEGER)) AS cnt
      FROM f
    ),
    tt AS (
      SELECT complex_id, t, MAX(area) AS area, COUNT(*) AS trade_n, MAX(deal_date) AS last_date, AVG(price) AS avg_price,
        AVG(CASE WHEN rn IN ((MIN(cnt, @n) + 1) / 2, (MIN(cnt, @n) + 2) / 2) THEN price END) AS median_price,
        MIN(COUNT(*), @n) AS median_n
      FROM tr GROUP BY complex_id, t
    ),
    lt AS (
      SELECT complex_id, CAST(area AS INTEGER) AS t, MAX(area) AS area, COUNT(*) AS ask_n,
        MIN(asking_price) AS ask_min, MAX(asking_price) AS ask_max
      FROM listings WHERE ${listingWhere.join(" AND ")} GROUP BY complex_id, CAST(area AS INTEGER)
    ),
    types AS (
      SELECT k.complex_id, k.t, COALESCE(tt.area, lt.area) AS area, COALESCE(tt.trade_n, 0) AS trade_n, tt.last_date,
        ${typePrice} AS price, CASE WHEN tt.trade_n IS NULL THEN 0 WHEN ${f.priceBasis === "avg" ? "1" : "0"} THEN tt.trade_n ELSE tt.median_n END AS price_n,
        tt.median_price, COALESCE(lt.ask_n, 0) AS ask_n, lt.ask_min, lt.ask_max
      FROM (SELECT complex_id, t FROM tt UNION SELECT complex_id, t FROM lt) k
      LEFT JOIN tt ON tt.complex_id = k.complex_id AND tt.t = k.t
      LEFT JOIN lt ON lt.complex_id = k.complex_id AND lt.t = k.t
    ),
    rep AS (
      SELECT complex_id, t AS rep_type, area AS rep_area, price AS rep_price, price_n AS rep_price_n, trade_n AS rep_trade_n,
        last_date AS rep_last_date, price / (area / 3.3058) AS rep_ppp, ask_n, ask_min, ask_max,
        (ask_min * 1.0 / median_price - 1) * 100 AS ask_gap_pct
      FROM (
        SELECT *, ROW_NUMBER() OVER (
          PARTITION BY complex_id ORDER BY trade_n > 0 DESC, ABS(t - @target), trade_n + ask_n DESC, t
        ) AS rk FROM types
      ) WHERE rk = 1
    ),
    type_json AS (
      SELECT complex_id, json_group_array(json_object(
        't', t, 'area', area, 'trade_n', trade_n, 'price', price, 'last_date', last_date,
        'ask_n', ask_n, 'ask_min', ask_min, 'ask_max', ask_max)) AS types
      FROM (SELECT * FROM types ORDER BY complex_id, t) GROUP BY complex_id
    )
    SELECT c.id, c.name, c.sido, c.sigungu, c.dong, c.address, c.lat, c.lng, c.households, c.buildings,
      c.build_year, c.station_name, c.station_lines, c.station_distance_m,
      COALESCE(agg.trade_count, 0) AS trade_count, rep.rep_type, rep.rep_area, rep.rep_price,
      COALESCE(rep.rep_price_n, 0) AS rep_price_n, COALESCE(rep.rep_trade_n, 0) AS rep_trade_n, rep.rep_last_date, rep.rep_ppp,
      COALESCE(rep.ask_n, 0) AS listing_count, rep.ask_min, rep.ask_max, rep.ask_gap_pct, type_json.types
    FROM complexes c
    LEFT JOIN agg ON agg.complex_id = c.id
    LEFT JOIN rep ON rep.complex_id = c.id
    LEFT JOIN type_json ON type_json.complex_id = c.id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY ${SORT_SQL[f.sort]}, c.name
    LIMIT @limit`;
  const rows = db.prepare(sql).all(params) as (Omit<ComplexRow, "types"> & { types: string | null })[];
  return rows.map((r) => ({ ...r, types: r.types ? (JSON.parse(r.types) as AreaType[]) : [] }));
}

export function getRegions() {
  const db = getDb();
  return db
    .prepare(
      `SELECT sido, sigungu, dong, COUNT(*) AS count FROM complexes GROUP BY sido, sigungu, dong ORDER BY sido, sigungu, dong`,
    )
    .all() as { sido: string; sigungu: string; dong: string; count: number }[];
}

export function getMeta() {
  const db = getDb();
  const rows = db.prepare("SELECT key, value FROM meta").all() as { key: string; value: string }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, string>;
}

export function getComplexDetail(id: number) {
  const db = getDb();
  const complex = db.prepare("SELECT * FROM complexes WHERE id = ?").get(id);
  if (!complex) return null;
  const trades = db
    .prepare("SELECT deal_date, price, area, floor FROM trades WHERE complex_id = ? ORDER BY deal_date DESC LIMIT 200")
    .all(id) as { deal_date: string; price: number; area: number; floor: number | null }[];
  const byArea = db
    .prepare(
      `SELECT ROUND(MAX(area), 1) AS area, COUNT(*) AS count, AVG(price) AS avg_price, MAX(deal_date) AS latest_date
       FROM trades WHERE complex_id = ? AND deal_date >= ? GROUP BY ROUND(area, 0) ORDER BY area`,
    )
    .all(id, sinceDate(12)) as { area: number; count: number; avg_price: number; latest_date: string }[];
  const listings = db
    .prepare(
      "SELECT area, asking_price, floor, listed_date, source FROM listings WHERE complex_id = ? ORDER BY area, asking_price LIMIT 200",
    )
    .all(id) as { area: number; asking_price: number; floor: number | null; listed_date: string; source: string }[];
  const askByArea = db
    .prepare(
      `WITH l AS (
         SELECT ROUND(area, 0) AS a, ROUND(MAX(area), 1) AS area, COUNT(*) AS count, MIN(asking_price) AS min_ask,
           MAX(asking_price) AS max_ask
         FROM listings WHERE complex_id = @id GROUP BY ROUND(area, 0)
       ),
       t AS (
         SELECT ROUND(area, 0) AS a, AVG(price) AS recent_price FROM (
           SELECT area, price, ROW_NUMBER() OVER (PARTITION BY ROUND(area, 0) ORDER BY deal_date DESC, id DESC) AS rn
           FROM trades WHERE complex_id = @id
         ) WHERE rn <= 3 GROUP BY ROUND(area, 0)
       )
       SELECT l.area, l.count, l.min_ask, l.max_ask, t.recent_price, (l.min_ask * 1.0 / t.recent_price - 1) * 100 AS gap_pct
       FROM l LEFT JOIN t ON t.a = l.a ORDER BY l.area`,
    )
    .all({ id }) as {
    area: number;
    count: number;
    min_ask: number;
    max_ask: number;
    recent_price: number | null;
    gap_pct: number | null;
  }[];
  return { complex, trades, byArea, listings, askByArea };
}
