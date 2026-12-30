import fs from "node:fs";
import path from "node:path";
import type { LawdCode } from "../../data/lawd-codes";
import { callAllPages, callDataGoKr } from "./datagokr";
import type { ComplexInput, Dataset, IngestReport, TradeInput } from "./types";

// 엔드포인트는 data.go.kr 의 서비스 개편에 대비해 환경변수로 바꿀 수 있습니다.
const MOLIT_TRADE_URL =
  process.env.MOLIT_TRADE_URL ||
  "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade";
const KAPT_LIST_URL =
  process.env.KAPT_LIST_URL || "https://apis.data.go.kr/1613000/AptListService4/getSigunguAptList4";
const KAPT_BASIC_URL =
  process.env.KAPT_BASIC_URL ||
  "https://apis.data.go.kr/1613000/AptBasisInfoServiceV5/getAphusBassInfoV5";

type Options = {
  serviceKey: string;
  kakaoRestKey?: string;
  regions: LawdCode[];
  months: number;
  cacheDir: string;
  log?: (msg: string) => void;
};

type KaptComplex = {
  kaptCode: string;
  kaptName: string;
  bjdCode: string;
  dong: string;
  households: number | null;
  buildings: number | null;
  approvalDate: string | null;
  address: string | null;
  roadAddress: string | null;
};

type RawTrade = TradeInput & { aptNm: string; aptSeq: string; umdNm: string; umdCd: string; jibun: string; buildYear: number | null };

const str = (v: unknown) => (v == null ? "" : String(v).trim());
const num = (v: unknown) => {
  const n = Number(str(v).replace(/,/g, ""));
  return Number.isFinite(n) && str(v) !== "" ? n : null;
};

export function normalizeName(name: string) {
  return name
    .replace(/\(.*?\)/g, "")
    .replace(/아파트|APT/gi, "")
    .replace(/[\s·.\-_]/g, "")
    .toLowerCase();
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out;
}

function recentMonths(n: number, now = new Date()) {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

// K-apt 서버는 HTTP_ERROR(04)를 간헐적으로 냅니다. 연속 실패가 쌓이면 잠시 쉬었다가 재개하고,
// 그래도 계속되거나 한도 초과(22)이면 이번 실행에서는 기본정보 호출을 멈춥니다.
const BASIC_FAIL_LIMIT = 20;
const BASIC_PAUSE_MS = 120_000;
const BASIC_MAX_PAUSES = 5;
let basicFailStreak = 0;
let basicPauses = 0;
let basicPause: Promise<void> | null = null;
let basicStopped = false;
const report: IngestReport = {
  basicFailed: 0,
  basicOutage: false,
  basicBudgetExhausted: false,
  basicMissing: 0,
  listFailedRegions: [],
  geocodeEnabled: false,
};

async function onBasicFailure(opts: Options, err: Error) {
  if (/API 오류 22/.test(err.message)) {
    if (!basicStopped) opts.log?.(`  ! 기본정보 일일 한도 초과 응답 — 이번 실행에서는 나머지 기본정보 호출을 건너뜁니다.`);
    basicStopped = true;
    return;
  }
  if (++basicFailStreak < BASIC_FAIL_LIMIT || basicPause) return;
  if (++basicPauses > BASIC_MAX_PAUSES) {
    if (!basicStopped) opts.log?.(`  ! 기본정보 장애 지속 — 이번 실행에서는 나머지 기본정보 호출을 건너뜁니다.`);
    basicStopped = true;
    report.basicOutage = true;
    return;
  }
  opts.log?.(`  ! 기본정보 연속 ${BASIC_FAIL_LIMIT}회 실패 — ${BASIC_PAUSE_MS / 1000}초 쉬고 재개합니다(${basicPauses}/${BASIC_MAX_PAUSES}).`);
  basicPause = new Promise((r) => setTimeout(r, BASIC_PAUSE_MS)).then(() => {
    basicFailStreak = 0;
    basicPause = null;
  });
}

// 기본정보 API 는 하루(한국 시간 자정 초기화) 호출 한도가 있어, 사용량을 파일에 남겨 여러 번 실행해도 넘지 않게 합니다.
const BASIC_DAILY_LIMIT = Number(process.env.KAPT_BASIC_DAILY_LIMIT ?? 4800);
const kstDate = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
let basicUsage: { date: string; count: number } | null = null;
let budgetLogged = false;

function takeBasicBudget(opts: Options) {
  const file = path.join(opts.cacheDir, "kapt-basic-usage.json");
  basicUsage ??= readJson(file, { date: kstDate(), count: 0 });
  const today = kstDate();
  if (basicUsage.date !== today) basicUsage = { date: today, count: 0 };
  if (basicUsage.count >= BASIC_DAILY_LIMIT) {
    if (!budgetLogged) opts.log?.(`  ! 기본정보 오늘(${today}) 한도 ${BASIC_DAILY_LIMIT}건 소진 — 나머지는 다음 실행에서 이어 받습니다.`);
    budgetLogged = true;
    report.basicBudgetExhausted = true;
    return false;
  }
  budgetLogged = false;
  basicUsage.count++;
  fs.writeFileSync(file, JSON.stringify(basicUsage));
  return true;
}

async function fetchKaptComplexes(opts: Options, region: LawdCode): Promise<KaptComplex[]> {
  const listCacheFile = path.join(opts.cacheDir, `kapt-list-${region.code}.json`);
  let list = readJson<Record<string, unknown>[] | null>(listCacheFile, null);
  if (!list) {
    try {
      list = await callAllPages(KAPT_LIST_URL, opts.serviceKey, { sigunguCode: region.code });
      if (list.length) fs.writeFileSync(listCacheFile, JSON.stringify(list));
    } catch (err) {
      // K-apt 장애 시에도 실거래가만으로 단지를 만들 수 있도록 계속 진행합니다.
      opts.log?.(`  ! 단지목록 실패 ${region.code}: ${(err as Error).message}`);
      report.listFailedRegions.push(`${region.sido} ${region.sigungu}`);
      return [];
    }
  }
  const cacheFile = path.join(opts.cacheDir, "kapt-basic.json");
  const cache = readJson<Record<string, Record<string, unknown>>>(cacheFile, {});
  let fetched = 0;
  const result = await mapLimit(list, 4, async (row) => {
    const kaptCode = str(row.kaptCode);
    let info = cache[kaptCode];
    if (!info && basicPause) await basicPause;
    if (!info && (basicStopped || !takeBasicBudget(opts))) {
      info = {};
    } else if (!info) {
      try {
        // 재시도도 한도에 들어가므로 한 번씩 한도를 확인하며 다시 부릅니다.
        const body = await callDataGoKr(KAPT_BASIC_URL, opts.serviceKey, { kaptCode }, 0).catch(async (err) => {
          if (!takeBasicBudget(opts)) throw err;
          await new Promise((r) => setTimeout(r, 1000));
          return callDataGoKr(KAPT_BASIC_URL, opts.serviceKey, { kaptCode }, 0);
        });
        info = (body.item ?? body.items[0] ?? {}) as Record<string, unknown>;
        cache[kaptCode] = info;
        if (++fetched % 50 === 0) fs.writeFileSync(cacheFile, JSON.stringify(cache));
        basicFailStreak = 0;
      } catch (err) {
        opts.log?.(`  ! 기본정보 실패 ${kaptCode}: ${(err as Error).message}`);
        report.basicFailed++;
        await onBasicFailure(opts, err as Error);
        info = {};
      }
    }
    const usedate = str(info.kaptUsedate);
    return {
      kaptCode,
      kaptName: str(row.kaptName),
      bjdCode: str(row.bjdCode || info.bjdCode),
      // 시 아래 구가 있는 지역은 as3=구, as4=동 이므로 동/가/리/읍/면으로 끝나는 값을 고릅니다.
      dong: [str(row.as3), str(row.as4)].filter((v) => /(동|가|리|읍|면)$/.test(v)).pop() ?? "",
      households: num(info.kaptdaCnt),
      buildings: num(info.kaptDongCnt),
      approvalDate: usedate.length >= 8 ? `${usedate.slice(0, 4)}-${usedate.slice(4, 6)}-${usedate.slice(6, 8)}` : null,
      address: str(info.kaptAddr) || null,
      roadAddress: str(info.doroJuso) || null,
    } satisfies KaptComplex;
  });
  fs.writeFileSync(cacheFile, JSON.stringify(cache));
  return result;
}

async function fetchTrades(opts: Options, region: LawdCode): Promise<RawTrade[]> {
  const out: RawTrade[] = [];
  for (const [i, ym] of recentMonths(opts.months).entries()) {
    // 실거래 신고 기한(30일) 때문에 최근 두 달은 매번 새로 받고, 그 이전 달만 캐시합니다.
    const cacheFile = path.join(opts.cacheDir, "trades", `${region.code}-${ym}.json`);
    let items = i >= 2 ? readJson<Record<string, unknown>[] | null>(cacheFile, null) : null;
    if (!items) {
      items = await callAllPages(MOLIT_TRADE_URL, opts.serviceKey, { LAWD_CD: region.code, DEAL_YMD: ym });
      if (i >= 2) {
        fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
        fs.writeFileSync(cacheFile, JSON.stringify(items));
      }
    }
    for (const it of items) {
      if (str(it.cdealType) === "O") continue; // 해제된 거래 제외
      const y = num(it.dealYear), m = num(it.dealMonth), d = num(it.dealDay);
      const price = num(it.dealAmount);
      const area = num(it.excluUseAr);
      if (!y || !m || !d || !price || !area) continue;
      out.push({
        dealDate: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        price,
        area,
        floor: num(it.floor),
        aptNm: str(it.aptNm),
        aptSeq: str(it.aptSeq),
        umdNm: str(it.umdNm),
        umdCd: str(it.umdCd),
        jibun: str(it.jibun),
        buildYear: num(it.buildYear),
      });
    }
    opts.log?.(`  ${region.sigungu} ${ym}: 누적 ${out.length}건`);
  }
  return out;
}

async function geocode(opts: Options, query: string, cache: Record<string, [number, number] | null>) {
  if (!opts.kakaoRestKey || !query) return null;
  if (query in cache) return cache[query];
  const url = `https://dapi.kakao.com/v2/local/search/address.json?query=${encodeURIComponent(query)}`;
  try {
    const res = await fetch(url, { headers: { Authorization: `KakaoAK ${opts.kakaoRestKey}` } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { documents?: { x: string; y: string }[] };
    const doc = json.documents?.[0];
    cache[query] = doc ? [Number(doc.y), Number(doc.x)] : null;
  } catch {
    return null;
  }
  return cache[query];
}

function matchKapt(trades: RawTrade[], sggCode: string, kapts: KaptComplex[]) {
  const t = trades[0];
  const bjd = `${sggCode}${t.umdCd}`;
  const target = normalizeName(t.aptNm);
  const sameDong = kapts.filter((k) => k.bjdCode === bjd || k.dong === t.umdNm);
  const pool = sameDong.length ? sameDong : kapts;
  return (
    pool.find((k) => normalizeName(k.kaptName) === target) ??
    pool.find((k) => {
      const n = normalizeName(k.kaptName);
      return n.length >= 2 && target.length >= 2 && (n.includes(target) || target.includes(n));
    }) ??
    null
  );
}

/** 국토부 실거래가 + K-apt 단지정보를 수집해 단지 단위로 집계합니다. */
export async function buildApiDataset(opts: Options): Promise<Dataset> {
  fs.mkdirSync(opts.cacheDir, { recursive: true });
  const geoCacheFile = path.join(opts.cacheDir, "geocode.json");
  const geoCache = readJson<Record<string, [number, number] | null>>(geoCacheFile, {});
  const complexes: ComplexInput[] = [];

  for (const region of opts.regions) {
    opts.log?.(`▶ ${region.sido} ${region.sigungu} (${region.code})`);
    const [kapts, trades] = await Promise.all([fetchKaptComplexes(opts, region), fetchTrades(opts, region)]);

    const groups = new Map<string, RawTrade[]>();
    for (const t of trades) {
      const key = t.aptSeq || `${t.umdCd}:${normalizeName(t.aptNm)}`;
      groups.set(key, [...(groups.get(key) ?? []), t]);
    }

    const byKapt = new Map<string, ComplexInput>();
    for (const k of kapts) {
      byKapt.set(k.kaptCode, {
        sourceKey: `kapt:${k.kaptCode}`,
        kaptCode: k.kaptCode,
        name: k.kaptName,
        sido: region.sido,
        sigungu: region.sigungu,
        dong: k.dong,
        address: k.address,
        roadAddress: k.roadAddress,
        lawdCd: region.code,
        households: k.households,
        buildings: k.buildings,
        approvalDate: k.approvalDate,
        buildYear: k.approvalDate ? Number(k.approvalDate.slice(0, 4)) : null,
        trades: [],
      });
    }

    for (const [key, group] of groups) {
      const kapt = matchKapt(group, region.code, kapts);
      const tradesOnly = group.map(({ dealDate, price, area, floor }) => ({ dealDate, price, area, floor }));
      if (kapt) {
        const c = byKapt.get(kapt.kaptCode)!;
        c.trades.push(...tradesOnly);
        c.buildYear ??= group[0].buildYear;
      } else {
        const t = group[0];
        byKapt.set(`trade:${key}`, {
          sourceKey: `trade:${region.code}:${key}`,
          name: t.aptNm,
          sido: region.sido,
          sigungu: region.sigungu,
          dong: t.umdNm,
          address: `${region.sido} ${region.sigungu} ${t.umdNm} ${t.jibun}`.trim(),
          lawdCd: region.code,
          buildYear: t.buildYear,
          trades: tradesOnly,
        });
      }
    }

    const regionComplexes = [...byKapt.values()];
    await mapLimit(regionComplexes, 4, async (c) => {
      const coords =
        (await geocode(opts, c.roadAddress ?? "", geoCache)) ?? (await geocode(opts, c.address ?? "", geoCache));
      if (coords) [c.lat, c.lng] = coords;
    });
    fs.writeFileSync(geoCacheFile, JSON.stringify(geoCache));
    const missingBasic = kapts.filter((k) => k.households == null && k.approvalDate == null).length;
    report.basicMissing += missingBasic;
    opts.log?.(`  단지 ${regionComplexes.length}개, 거래 ${trades.length}건, 기본정보 미수집 ${missingBasic}개`);
    complexes.push(...regionComplexes);
  }
  report.geocodeEnabled = Boolean(opts.kakaoRestKey);
  return { source: "api", complexes, report };
}
