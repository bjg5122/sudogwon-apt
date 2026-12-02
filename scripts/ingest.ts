/**
 * 데이터 적재 스크립트
 *
 *   npm run ingest            # DATA_GO_KR_SERVICE_KEY 가 있으면 API, 없으면 샘플 데이터
 *   npm run ingest -- --sample
 *   npm run ingest -- --regions=11680,11650 --months=6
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
import { dbPath, openDb, writeDataset } from "../src/lib/db";
import { buildApiDataset } from "../src/lib/ingest/api";
import { buildSampleDataset } from "../src/lib/ingest/sample";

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

async function main() {
  const serviceKey = process.env.DATA_GO_KR_SERVICE_KEY;
  const useSample = arg("sample") === "true" || !serviceKey;
  const stations = loadStations();
  const db = openDb();

  if (useSample) {
    if (!serviceKey) console.log("DATA_GO_KR_SERVICE_KEY 가 없어 샘플 데이터로 적재합니다.");
    writeDataset(db, buildSampleDataset(), stations);
  } else {
    const wanted = (arg("regions") ?? process.env.INGEST_REGIONS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const regions = wanted.length ? LAWD_CODES.filter((r) => wanted.includes(r.code)) : LAWD_CODES;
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
