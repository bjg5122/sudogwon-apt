import { SAMPLE_COMPLEXES } from "../../data/sample-complexes";
import type { ComplexInput, Dataset, ListingInput, TradeInput } from "./types";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

/**
 * 샘플 단지 목록으로부터 최근 24개월치 매매 거래를 결정적으로 생성합니다.
 * 기준일(now)로부터 거꾸로 날짜를 만들기 때문에 언제 실행해도 "최근 N개월" 필터가 동작합니다.
 */
export function buildSampleDataset(now = new Date()): Dataset {
  const rand = mulberry32(20261202);
  const listingRand = mulberry32(20261206);
  const complexes: ComplexInput[] = SAMPLE_COMPLEXES.map((row, idx) => {
    const [name, sido, sigungu, dong, lat, lng, households, buildings, buildYear, price84, areas] = row;
    const areaTypes = areas && areas.length ? areas : [59.9, 84.9];
    const monthlyTrend = 0.002 + rand() * 0.006;
    const yearlyTrades = Math.max(2, Math.round((households / 260) * (0.6 + rand() * 0.8)));
    const trades: TradeInput[] = [];
    for (let i = 0; i < yearlyTrades * 2; i++) {
      const daysAgo = Math.floor(rand() * 730);
      const date = new Date(now.getTime() - daysAgo * 86400000);
      const area = areaTypes[Math.floor(rand() * areaTypes.length)];
      const monthsAgo = daysAgo / 30.4;
      const sizeFactor = Math.pow(area / 84.9, 0.82);
      const noise = 1 + (rand() - 0.5) * 0.08;
      const floorTotal = buildYear < 1990 ? 15 : 25 + Math.floor(rand() * 15);
      const floor = 1 + Math.floor(rand() * floorTotal);
      const floorFactor = floor <= 3 ? 0.95 : 1;
      const price = price84 * 10000 * sizeFactor * noise * floorFactor * Math.pow(1 - monthlyTrend, monthsAgo);
      trades.push({ dealDate: isoDate(date), price: Math.round(price / 100) * 100, area, floor });
    }
    trades.sort((a, b) => a.dealDate.localeCompare(b.dealDate));
    const listings = sampleListings(listingRand, now, price84, areaTypes, buildYear, households);
    return {
      sourceKey: `sample:${idx + 1}`,
      name,
      sido,
      sigungu,
      dong,
      address: `${sido} ${sigungu} ${dong}`,
      lat,
      lng,
      households,
      buildings,
      buildYear,
      approvalDate: `${buildYear}-01-01`,
      trades,
      listings,
    };
  });
  return { source: "sample", complexes };
}

/**
 * 단지별 매매 호가 샘플. 호가는 보통 최근 실거래보다 몇 % 높게 형성되므로 평형별로
 * 단지 고유 프리미엄(-3%~+12%)에 매물별 편차를 더합니다. 일부 단지·평형은 매물이 없습니다.
 * 거래 생성과 별도 시드를 써서 기존 샘플 거래는 바뀌지 않습니다.
 */
function sampleListings(
  rand: () => number,
  now: Date,
  price84: number,
  areaTypes: number[],
  buildYear: number,
  households: number,
): ListingInput[] {
  if (rand() < 0.08) return [];
  const premium = -0.03 + rand() * 0.15;
  const out: ListingInput[] = [];
  for (const area of areaTypes) {
    if (rand() < 0.15) continue;
    const count = 1 + Math.floor(rand() * Math.min(8, 2 + households / 800));
    const sizeFactor = Math.pow(area / 84.9, 0.82);
    for (let i = 0; i < count; i++) {
      const floorTotal = buildYear < 1990 ? 15 : 25 + Math.floor(rand() * 15);
      const floor = 1 + Math.floor(rand() * floorTotal);
      const floorFactor = floor <= 3 ? 0.95 : floor >= floorTotal - 5 ? 1.03 : 1;
      const noise = 1 + (rand() - 0.4) * 0.08;
      const price = price84 * 10000 * sizeFactor * (1 + premium) * noise * floorFactor;
      const daysAgo = Math.floor(rand() * 60);
      out.push({
        area,
        askingPrice: Math.round(price / 500) * 500,
        floor,
        listedDate: isoDate(new Date(now.getTime() - daysAgo * 86400000)),
        source: "sample",
        sourceListingId: null,
      });
    }
  }
  return out;
}
