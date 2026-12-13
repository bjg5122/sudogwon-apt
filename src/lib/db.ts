import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { STATIONS, type Station } from "../data/stations";
import { nearestStation } from "./geo";
import { buildSampleDataset } from "./ingest/sample";
import type { Dataset, ListingInput } from "./ingest/types";

export type DB = Database.Database;

export function dbPath() {
  return path.resolve(
    /*turbopackIgnore: true*/ process.env.SQLITE_PATH || path.join(process.cwd(), "data", "app.db"),
  );
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS complexes (
  id INTEGER PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE,
  kapt_code TEXT,
  name TEXT NOT NULL,
  sido TEXT NOT NULL,
  sigungu TEXT NOT NULL,
  dong TEXT NOT NULL,
  address TEXT,
  road_address TEXT,
  lawd_cd TEXT,
  lat REAL,
  lng REAL,
  households INTEGER,
  buildings INTEGER,
  build_year INTEGER,
  approval_date TEXT,
  station_name TEXT,
  station_lines TEXT,
  station_distance_m INTEGER
);
CREATE INDEX IF NOT EXISTS idx_complexes_region ON complexes (sido, sigungu, dong);
CREATE TABLE IF NOT EXISTS trades (
  id INTEGER PRIMARY KEY,
  complex_id INTEGER NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  deal_date TEXT NOT NULL,
  price INTEGER NOT NULL,
  area REAL NOT NULL,
  floor INTEGER
);
CREATE INDEX IF NOT EXISTS idx_trades_complex_date ON trades (complex_id, deal_date);
CREATE INDEX IF NOT EXISTS idx_trades_date ON trades (deal_date);
CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY,
  complex_id INTEGER NOT NULL REFERENCES complexes(id) ON DELETE CASCADE,
  area REAL NOT NULL,
  asking_price INTEGER NOT NULL,
  floor INTEGER,
  listed_date TEXT NOT NULL,
  source TEXT NOT NULL,
  source_listing_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_listings_complex ON listings (complex_id, area);
CREATE INDEX IF NOT EXISTS idx_listings_source ON listings (source);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
`;

export type ListingRow = ListingInput & { complexId: number };

export function openDb(file = dbPath()): DB {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  return db;
}

/** 데이터셋 전체를 교체 저장합니다. 단지별 최근접 역은 저장 시점에 계산합니다. */
export function writeDataset(db: DB, dataset: Dataset, stations: Station[] = STATIONS) {
  const insertComplex = db.prepare(`
    INSERT INTO complexes (source_key, kapt_code, name, sido, sigungu, dong, address, road_address, lawd_cd,
      lat, lng, households, buildings, build_year, approval_date, station_name, station_lines, station_distance_m)
    VALUES (@sourceKey, @kaptCode, @name, @sido, @sigungu, @dong, @address, @roadAddress, @lawdCd,
      @lat, @lng, @households, @buildings, @buildYear, @approvalDate, @stationName, @stationLines, @stationDistance)
  `);
  const insertTrade = db.prepare(
    `INSERT INTO trades (complex_id, deal_date, price, area, floor) VALUES (?, ?, ?, ?, ?)`,
  );
  const setMeta = db.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)`);
  const listings: ListingRow[] = [];

  const tx = db.transaction(() => {
    db.exec("DELETE FROM listings; DELETE FROM trades; DELETE FROM complexes;");
    let tradeCount = 0;
    for (const c of dataset.complexes) {
      const near = c.lat != null && c.lng != null ? nearestStation(c.lat, c.lng, stations) : null;
      const { lastInsertRowid } = insertComplex.run({
        sourceKey: c.sourceKey,
        kaptCode: c.kaptCode ?? null,
        name: c.name,
        sido: c.sido,
        sigungu: c.sigungu,
        dong: c.dong,
        address: c.address ?? null,
        roadAddress: c.roadAddress ?? null,
        lawdCd: c.lawdCd ?? null,
        lat: c.lat ?? null,
        lng: c.lng ?? null,
        households: c.households ?? null,
        buildings: c.buildings ?? null,
        buildYear: c.buildYear ?? null,
        approvalDate: c.approvalDate ?? null,
        stationName: near?.station.name ?? null,
        stationLines: near ? near.station.lines.join(",") : null,
        stationDistance: near ? Math.round(near.distance) : null,
      });
      for (const t of c.trades) {
        insertTrade.run(lastInsertRowid, t.dealDate, t.price, t.area, t.floor);
        tradeCount++;
      }
      for (const l of c.listings ?? []) listings.push({ ...l, complexId: Number(lastInsertRowid) });
    }
    setMeta.run("source", dataset.source);
    setMeta.run("ingested_at", new Date().toISOString());
    setMeta.run("complex_count", String(dataset.complexes.length));
    setMeta.run("trade_count", String(tradeCount));
    db.prepare("DELETE FROM meta WHERE key LIKE 'listing%'").run();
    if (listings.length) insertListings(db, listings);
  });
  tx();
}

function insertListings(db: DB, rows: ListingRow[]) {
  const insert = db.prepare(
    `INSERT INTO listings (complex_id, area, asking_price, floor, listed_date, source, source_listing_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const r of rows) {
    insert.run(r.complexId, r.area, Math.round(r.askingPrice), r.floor ?? null, r.listedDate, r.source, r.sourceListingId ?? null);
  }
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM listings").get() as { n: number };
  const sources = db.prepare("SELECT DISTINCT source FROM listings ORDER BY source").all() as { source: string }[];
  const setMeta = db.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)`);
  setMeta.run("listing_count", String(n));
  setMeta.run("listing_sources", sources.map((s) => s.source).join(","));
  setMeta.run("listings_ingested_at", new Date().toISOString());
}

/**
 * 호가 스냅샷 교체. 같은 source 의 기존 매물을 지우고 새로 넣습니다(다른 source 는 유지).
 * `replaceAll` 이면 source 와 무관하게 전부 교체합니다.
 */
export function replaceListings(db: DB, source: string, rows: ListingRow[], replaceAll = false) {
  db.transaction(() => {
    if (replaceAll) db.prepare("DELETE FROM listings").run();
    else db.prepare("DELETE FROM listings WHERE source = ?").run(source);
    insertListings(db, rows);
  })();
}

/** 호가 테이블 도입 이전에 만든 샘플 DB 에 샘플 호가를 채웁니다. */
function backfillSampleListings(db: DB) {
  const meta = db.prepare("SELECT value FROM meta WHERE key = ?");
  if ((meta.get("source") as { value: string } | undefined)?.value !== "sample") return;
  if (meta.get("listing_count")) return;
  const ids = new Map(
    (db.prepare("SELECT id, source_key FROM complexes").all() as { id: number; source_key: string }[]).map((r) => [r.source_key, r.id]),
  );
  const rows: ListingRow[] = [];
  for (const c of buildSampleDataset().complexes) {
    const complexId = ids.get(c.sourceKey);
    if (complexId != null) for (const l of c.listings ?? []) rows.push({ ...l, complexId });
  }
  replaceListings(db, "sample", rows);
}

const globalForDb = globalThis as unknown as { __aptDb?: DB };

/** 앱용 싱글턴 커넥션. DB가 비어 있으면 샘플 데이터로 자동 초기화합니다. */
export function getDb(): DB {
  if (globalForDb.__aptDb) return globalForDb.__aptDb;
  const db = openDb();
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM complexes").get() as { n: number };
  if (n === 0) writeDataset(db, buildSampleDataset());
  else backfillSampleListings(db);
  globalForDb.__aptDb = db;
  return db;
}
