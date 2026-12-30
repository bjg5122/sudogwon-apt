/**
 * 데이터 적재 스크립트
 *
 *   npm run ingest            # DATA_GO_KR_SERVICE_KEY 가 있으면 API, 없으면 샘플 데이터
 *   npm run ingest -- --sample
 *   npm run ingest -- --regions=11680,11650 --months=6
 *   npm run ingest -- --trigger=cli   # 화면의 '데이터 업데이트'와 같은 경로(잠금·상태 기록)
 *
 * 환경변수
 *   DATA_GO_KR_SERVICE_KEY  공공데이터포털 일반 인증키 (실거래가 + K-apt 공용)
 *   KAKAO_REST_API_KEY      (선택) 단지 주소 → 좌표 변환용 카카오 로컬 REST 키
 *   INGEST_REGIONS          (선택) 수집할 LAWD_CD 목록, 쉼표 구분. 기본: 수도권 전체
 *   INGEST_MONTHS           (선택) 수집할 최근 개월 수. 기본 12
 *   STATIONS_CSV            (선택) name,lines,lat,lng 헤더의 역 좌표 CSV (lines 는 | 구분)
 *   SQLITE_PATH             (선택) DB 파일 경로. 기본 ./data/app.db
 */
import fs from "node:fs";
import path from "node:path";
import { LAWD_CODES } from "../src/data/lawd-codes";
import { STATIONS, type Station } from "../src/data/stations";
import {
  acquireUpdateLock,
  releaseUpdateLock,
  writeUpdateState,
  type UpdateSummary,
  type UpdateTrigger,
} from "../src/lib/dataUpdate";
import { dbPath, openDb, replaceListings, writeDataset, type ListingRow } from "../src/lib/db";
import { buildApiDataset } from "../src/lib/ingest/api";
import { buildSampleDataset } from "../src/lib/ingest/sample";
import type { IngestReport } from "../src/lib/ingest/types";

function arg(name: string) {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes("=") ? hit.split("=").slice(1).join("=") : "true";
}

function loadStations(): Station[] {
  const file = process.env.STATIONS_CSV;
  if (!file) return STATIONS;
  const [header, ...lines] = fs.readFileSync(file, "utf8").trim().split(/\r?\n/);
  const cols = header.split(",").map((c) => c.trim());
  const idx = (c: string) => cols.indexOf(c);
  return lines.map((line) => {
    const v = line.split(",");
    return {
      name: v[idx("name")],
      lines: (v[idx("lines")] ?? "").split("|").filter(Boolean),
      lat: Number(v[idx("lat")]),
      lng: Number(v[idx("lng")]),
    };
  });
}

function regionsFrom(list: string | undefined) {
  const wanted = (list ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return wanted.length ? LAWD_CODES.filter((r) => wanted.includes(r.code)) : LAWD_CODES;
}

function warningsFrom(report: IngestReport | undefined): string[] {
  if (!report) return [];
  const n = (v: number) => v.toLocaleString("ko-KR");
  const out: string[] = [];
  if (report.basicFailed > 0 || report.basicOutage) {
    out.push(`정부 서버(K-apt) 장애로 단지 기본정보 ${n(report.basicFailed)}건을 받지 못했습니다. 다음 업데이트 때 다시 받습니다.`);
  }
  const failed = report.listFailedRegions;
  if (failed.length) {
    const names = failed.slice(0, 3).join(", ") + (failed.length > 3 ? ` 외 ${failed.length - 3}곳` : "");
    out.push(`정부 서버(K-apt) 장애로 ${failed.length}개 시군구(${names})의 단지 목록을 받지 못했습니다. 이 지역 단지는 실거래가로만 표시됩니다.`);
  }
  if (report.basicBudgetExhausted) {
    out.push(`단지 기본정보 하루 조회 한도에 도달해 남은 ${n(report.basicMissing)}건은 내일 이어 받습니다.`);
  }
  if (!report.geocodeEnabled) out.push("카카오 키가 없어 단지 좌표는 갱신하지 않았습니다.");
  return out;
}

function summaryFrom(db: ReturnType<typeof openDb>, report: IngestReport | undefined): UpdateSummary {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS complexes, SUM(households IS NOT NULL) AS basicFilled, SUM(lat IS NOT NULL) AS geocoded,
        (SELECT COUNT(*) FROM trades) AS trades FROM complexes`,
    )
    .get() as Omit<UpdateSummary, "basicMissing">;
  return { ...row, basicFilled: row.basicFilled ?? 0, geocoded: row.geocoded ?? 0, basicMissing: report?.basicMissing ?? 0 };
}

function koreanError(err: unknown) {
  const msg = (err as Error)?.message ?? String(err);
  const safe = msg.replace(/serviceKey=[^&\s"']*/gi, "serviceKey=***").slice(0, 200);
  if (/fetch failed|timeout|aborted|ENOTFOUND|ECONN/i.test(msg)) return "정부 서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 잠시 후 다시 시도해 주세요.";
  if (/^(HTTP \d|API 오류)/.test(msg)) return `정부 서버(국토교통부 실거래가) 장애로 업데이트하지 못했습니다. 잠시 후 다시 시도해 주세요. (${safe})`;
  return `업데이트 중 오류가 발생했습니다: ${safe}`;
}

/** 화면의 '데이터 업데이트' 버튼·자동 업데이트로 실행될 때의 경로. 잠금과 상태 기록을 맡습니다. */
async function runUpdate(trigger: UpdateTrigger) {
  if (!acquireUpdateLock()) {
    console.log("이미 다른 업데이트가 실행 중이라 종료합니다.");
    return;
  }
  writeUpdateState({ status: "running", trigger, startedAt: new Date().toISOString(), finishedAt: undefined, error: undefined, warnings: [], summary: undefined });
  const db = openDb();
  try {
    const serviceKey = process.env.DATA_GO_KR_SERVICE_KEY;
    if (!serviceKey) throw new Error("공공데이터 인증키(DATA_GO_KR_SERVICE_KEY)가 .env.local 에 없어 업데이트할 수 없습니다.");
    if (!process.env.KAKAO_REST_API_KEY) console.warn("KAKAO_REST_API_KEY 가 없어 좌표는 갱신하지 않습니다.");
    const dataset = await buildApiDataset({
      serviceKey,
      kakaoRestKey: process.env.KAKAO_REST_API_KEY,
      regions: regionsFrom(process.env.INGEST_REGIONS),
      months: Number(process.env.INGEST_MONTHS ?? 12),
      cacheDir: path.join(path.dirname(dbPath()), "cache"),
      log: (m) => console.log(m),
    });
    const keptListings = db
      .prepare(
        `SELECT c.source_key AS sourceKey, l.area, l.asking_price AS askingPrice, l.floor, l.listed_date AS listedDate,
          l.source, l.source_listing_id AS sourceListingId FROM listings l JOIN complexes c ON c.id = l.complex_id`,
      )
      .all() as (Omit<ListingRow, "complexId"> & { sourceKey: string })[];
    writeDataset(db, dataset, loadStations());
    // writeDataset 은 단지 id 를 새로 매기며 호가를 지우므로, 같은 단지의 호가를 다시 붙입니다.
    if (keptListings.length) {
      const ids = new Map(
        (db.prepare("SELECT id, source_key FROM complexes").all() as { id: number; source_key: string }[]).map((r) => [r.source_key, r.id]),
      );
      const rows = keptListings.flatMap(({ sourceKey, ...l }) => (ids.has(sourceKey) ? [{ ...l, complexId: ids.get(sourceKey)! }] : []));
      replaceListings(db, "", rows, true);
    }
    const now = new Date().toISOString();
    const summary = summaryFrom(db, dataset.report);
    writeUpdateState({ status: "done", finishedAt: now, lastSuccessAt: now, warnings: warningsFrom(dataset.report), summary });
    console.log("완료", summary);
  } catch (err) {
    console.error(err);
    const msg = (err as Error)?.message ?? "";
    writeUpdateState({ status: "failed", finishedAt: new Date().toISOString(), error: msg.startsWith("공공데이터 인증키") ? msg : koreanError(err) });
    process.exitCode = 1;
  } finally {
    db.close();
    releaseUpdateLock();
  }
}

async function main() {
  const trigger = arg("trigger");
  if (trigger === "manual" || trigger === "auto" || trigger === "cli") return runUpdate(trigger);

  const serviceKey = process.env.DATA_GO_KR_SERVICE_KEY;
  const useSample = arg("sample") === "true" || !serviceKey;
  const stations = loadStations();
  const db = openDb();

  if (useSample) {
    if (!serviceKey) console.log("DATA_GO_KR_SERVICE_KEY 가 없어 샘플 데이터로 적재합니다.");
    writeDataset(db, buildSampleDataset(), stations);
  } else {
    const regions = regionsFrom(arg("regions") ?? process.env.INGEST_REGIONS);
    const months = Number(arg("months") ?? process.env.INGEST_MONTHS ?? 12);
    if (!process.env.KAKAO_REST_API_KEY) {
      console.warn("경고: KAKAO_REST_API_KEY 가 없어 좌표를 구할 수 없습니다. 지도 표시·역 거리 필터에서 빠집니다.");
    }
    const dataset = await buildApiDataset({
      serviceKey: serviceKey!,
      kakaoRestKey: process.env.KAKAO_REST_API_KEY,
      regions,
      months,
      cacheDir: path.join(path.dirname(dbPath()), "cache"),
      log: (m) => console.log(m),
    });
    writeDataset(db, dataset, stations);
  }

  const meta = Object.fromEntries(
    (db.prepare("SELECT key, value FROM meta").all() as { key: string; value: string }[]).map((r) => [r.key, r.value]),
  );
  console.log(`완료: ${dbPath()}`, meta);
  db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
