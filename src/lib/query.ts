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
  months: number;
  priceBasis: "latest" | "avg";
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
  trade_count: number;
  avg_price: number | null;
  min_price: number | null;
  max_price: number | null;
  avg_ppp: number | null;
  min_area: number | null;
  max_area: number | null;
  latest_price: number | null;
  latest_date: string | null;
  latest_area: number | null;
  latest_floor: number | null;
  listing_count: number;
  ask_min: number | null;
  ask_max: number | null;
  /** 평형별 (최저 호가 ÷ 동일 평형 최근 실거래 3건 평균 − 1)의 평균, % */
  ask_gap_pct: number | null;
};

const SORT_SQL: Record<SortKey, string> = {
  price_desc: "{basis} DESC NULLS LAST",
  price_asc: "{basis} ASC NULLS LAST",
  ppp_desc: "avg_ppp DESC NULLS LAST",
  ask_asc: "ask.ask_min ASC NULLS LAST",
  ask_desc: "ask.ask_max DESC NULLS LAST",
  gap_asc: "ask.ask_gap_pct ASC NULLS LAST",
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
    months: Math.min(Math.max(num(sp.get("months")) ?? 12, 1), 60),
    priceBasis: sp.get("priceBasis") === "avg" ? "avg" : "latest",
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

  const basis = f.priceBasis === "avg" ? "agg.avg_price" : "latest.price";
  const where: string[] = [];
  const add = (sql: string, key: string, value: string | number | undefined) => {
    if (value == null) return;
    where.push(sql);
    params[key] = value;
  };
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
  add(`${basis} >= @priceMin`, "priceMin", f.priceMin);
  add(`${basis} <= @priceMax`, "priceMax", f.priceMax);
  add("ask.ask_gap_pct >= @gapMin", "gapMin", f.gapMin);
  add("ask.ask_gap_pct <= @gapMax", "gapMax", f.gapMax);
  if (f.askMin != null || f.askMax != null) where.push("ask.listing_count > 0");
  if (f.areaMin != null || f.areaMax != null) where.push("(agg.trade_count > 0 OR ask.listing_count > 0)");

  const sql = `
    WITH f AS (
      SELECT id, complex_id, deal_date, price, area, floor,
        ROW_NUMBER() OVER (PARTITION BY complex_id ORDER BY deal_date DESC, id DESC) AS rn
      FROM trades WHERE ${tradeWhere.join(" AND ")}
    ),
    agg AS (
      SELECT complex_id, COUNT(*) AS trade_count, AVG(price) AS avg_price, MIN(price) AS min_price,
        MAX(price) AS max_price, AVG(price / (area / 3.3058)) AS avg_ppp, MIN(area) AS min_area, MAX(area) AS max_area
      FROM f GROUP BY complex_id
    ),
    latest AS (SELECT * FROM f WHERE rn = 1),
    recent_by_area AS (
      SELECT complex_id, ROUND(area, 0) AS a, AVG(price) AS recent_price FROM (
        SELECT complex_id, area, price,
          ROW_NUMBER() OVER (PARTITION BY complex_id, ROUND(area, 0) ORDER BY deal_date DESC, id DESC) AS arn
        FROM f
      ) WHERE arn <= 3 GROUP BY complex_id, ROUND(area, 0)
    ),
    ask_by_area AS (
      SELECT complex_id, ROUND(area, 0) AS a, COUNT(*) AS n, MIN(asking_price) AS min_ask, MAX(asking_price) AS max_ask
      FROM listings WHERE ${listingWhere.join(" AND ")} GROUP BY complex_id, ROUND(area, 0)
    ),
    ask AS (
      SELECT l.complex_id, SUM(l.n) AS listing_count, MIN(l.min_ask) AS ask_min, MAX(l.max_ask) AS ask_max,
        AVG((l.min_ask * 1.0 / r.recent_price - 1) * 100) AS ask_gap_pct
      FROM ask_by_area l LEFT JOIN recent_by_area r ON r.complex_id = l.complex_id AND r.a = l.a
      GROUP BY l.complex_id
    )
    SELECT c.id, c.name, c.sido, c.sigungu, c.dong, c.address, c.lat, c.lng, c.households, c.buildings,
      c.build_year, c.station_name, c.station_lines, c.station_distance_m,
      COALESCE(agg.trade_count, 0) AS trade_count, agg.avg_price, agg.min_price, agg.max_price, agg.avg_ppp,
      agg.min_area, agg.max_area, latest.price AS latest_price, latest.deal_date AS latest_date,
      latest.area AS latest_area, latest.floor AS latest_floor,
      COALESCE(ask.listing_count, 0) AS listing_count, ask.ask_min, ask.ask_max, ask.ask_gap_pct
    FROM complexes c
    LEFT JOIN agg ON agg.complex_id = c.id
    LEFT JOIN latest ON latest.complex_id = c.id
    LEFT JOIN ask ON ask.complex_id = c.id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY ${SORT_SQL[f.sort].replace("{basis}", basis)}, c.name
    LIMIT @limit`;
  return db.prepare(sql).all(params) as ComplexRow[];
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
