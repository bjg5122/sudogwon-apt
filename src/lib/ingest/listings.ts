import fs from "node:fs";
import type { DB, ListingRow } from "../db";
import { normalizeName } from "./api";
import { buildSampleDataset } from "./sample";
import type { ListingInput } from "./types";

/**
 * 호가 원천에서 받은 매물 1건. 단지는 다음 순서로 매칭합니다.
 *   complexKey(= complexes.source_key) → kaptCode → 단지명 + 시군구(+ 법정동)
 */
export type ListingRecord = ListingInput & {
  complexKey?: string | null;
  kaptCode?: string | null;
  complexName?: string | null;
  sigungu?: string | null;
  dong?: string | null;
};

/**
 * 호가 원천 어댑터. 실제 원천(제휴 API, 중개사 DB 덤프, 직접 수집 CSV 등)을 붙일 때
 * 이 인터페이스만 구현해 scripts/ingest-listings.ts 의 ADAPTERS 에 등록하면 됩니다.
 */
export interface ListingAdapter {
  /** listings.source 에 저장되는 값. 같은 source 는 적재 시 통째로 교체됩니다. */
  source: string;
  load(): Promise<ListingRecord[]>;
}

/** 샘플 단지(sample:N)용 결정적 호가 */
export function sampleListingAdapter(now = new Date()): ListingAdapter {
  return {
    source: "sample",
    async load() {
      return buildSampleDataset(now).complexes.flatMap((c) =>
        (c.listings ?? []).map((l) => ({ ...l, complexKey: c.sourceKey })),
      );
    },
  };
}

/**
 * CSV 어댑터. 헤더 이름으로 열을 찾으므로 순서는 자유입니다 (scripts/listings.example.csv 참고).
 *
 *   필수: area(전용㎡), asking_price(만원 또는 "12억 5,000"), 그리고 단지 식별 열 중 하나
 *         complex_key | kapt_code | complex_name + sigungu
 *   선택: dong, floor, listed_date(YYYY-MM-DD, 기본 오늘), listing_id
 */
export function csvListingAdapter(file: string, source = "csv"): ListingAdapter {
  return {
    source,
    async load() {
      const [header, ...rows] = parseCsv(fs.readFileSync(file, "utf8"));
      if (!header) return [];
      const col = (name: string) => header.findIndex((h) => h.trim().toLowerCase() === name);
      const idx = {
        complexKey: col("complex_key"),
        kaptCode: col("kapt_code"),
        complexName: col("complex_name"),
        sigungu: col("sigungu"),
        dong: col("dong"),
        area: col("area"),
        price: col("asking_price"),
        floor: col("floor"),
        listedDate: col("listed_date"),
        listingId: col("listing_id"),
      };
      if (idx.area < 0 || idx.price < 0) throw new Error(`${file}: area, asking_price 열이 필요합니다`);
      const today = new Date().toISOString().slice(0, 10);
      const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
      const out: ListingRecord[] = [];
      for (const r of rows) {
        const area = Number(get(r, idx.area));
        const askingPrice = parseKoreanPrice(get(r, idx.price));
        if (!Number.isFinite(area) || area <= 0 || askingPrice == null) continue;
        const floor = Number(get(r, idx.floor));
        out.push({
          complexKey: get(r, idx.complexKey) || null,
          kaptCode: get(r, idx.kaptCode) || null,
          complexName: get(r, idx.complexName) || null,
          sigungu: get(r, idx.sigungu) || null,
          dong: get(r, idx.dong) || null,
          area,
          askingPrice,
          floor: get(r, idx.floor) && Number.isFinite(floor) ? floor : null,
          listedDate: get(r, idx.listedDate) || today,
          source,
          sourceListingId: get(r, idx.listingId) || null,
        });
      }
      return out;
    },
  };
}

/** "125000" | "12.5억" | "12억 5,000" | "12억" → 만원 */
export function parseKoreanPrice(raw: string): number | null {
  const s = raw.replace(/[,\s원]/g, "");
  if (!s) return null;
  const m = s.match(/^(\d+(?:\.\d+)?)억(\d+)?(?:만)?$/);
  if (m) return Math.round(Number(m[1]) * 10000 + Number(m[2] ?? 0));
  const n = Number(s.replace(/만$/, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** 따옴표·이스케이프된 따옴표·필드 내 줄바꿈을 지원하는 최소 CSV 파서 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  row.push(field);
  if (row.some((v) => v !== "")) rows.push(row);
  return rows;
}

/** 어댑터 레코드를 DB 단지에 매칭합니다. 매칭 실패 건은 unmatched 로 돌려줍니다. */
export function matchListings(db: DB, records: ListingRecord[]) {
  const complexes = db.prepare("SELECT id, source_key, kapt_code, name, sigungu, dong FROM complexes").all() as {
    id: number;
    source_key: string;
    kapt_code: string | null;
    name: string;
    sigungu: string;
    dong: string;
  }[];
  const byKey = new Map(complexes.map((c) => [c.source_key, c.id]));
  const byKapt = new Map(complexes.filter((c) => c.kapt_code).map((c) => [c.kapt_code!, c.id]));
  const byName = new Map<string, typeof complexes>();
  for (const c of complexes) {
    const k = `${c.sigungu}|${normalizeName(c.name)}`;
    byName.set(k, [...(byName.get(k) ?? []), c]);
  }

  const matched: ListingRow[] = [];
  const unmatched: ListingRecord[] = [];
  for (const r of records) {
    let complexId = (r.complexKey && byKey.get(r.complexKey)) || (r.kaptCode && byKapt.get(r.kaptCode)) || undefined;
    if (complexId == null && r.complexName && r.sigungu) {
      const candidates = byName.get(`${r.sigungu}|${normalizeName(r.complexName)}`) ?? [];
      const pick = candidates.length > 1 && r.dong ? candidates.find((c) => c.dong === r.dong) : candidates[0];
      complexId = pick?.id;
    }
    if (complexId == null) {
      unmatched.push(r);
      continue;
    }
    matched.push({
      complexId,
      area: r.area,
      askingPrice: r.askingPrice,
      floor: r.floor ?? null,
      listedDate: r.listedDate,
      source: r.source,
      sourceListingId: r.sourceListingId ?? null,
    });
  }
  return { matched, unmatched };
}
