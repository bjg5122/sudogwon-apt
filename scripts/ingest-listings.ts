/**
 * 매매 호가 적재 스크립트. 단지(complexes)는 먼저 `npm run ingest` 로 적재되어 있어야 합니다.
 *
 *   npm run ingest:listings -- --sample                                  # 샘플 단지용 샘플 호가
 *   npm run ingest:listings -- --csv=scripts/listings.example.csv        # CSV (source=csv)
 *   npm run ingest:listings -- --csv=broker.csv --source=csv:broker-a     # 원천별로 따로 교체
 *   npm run ingest:listings -- --csv=all.csv --replace-all                # 다른 source 호가까지 삭제
 *
 * 같은 source 의 기존 호가는 통째로 교체됩니다(스냅샷). 단지를 다시 적재하면 호가도 지워지므로
 * `npm run ingest` 뒤에 이 스크립트를 다시 실행하세요.
 */
import { dbPath, openDb, replaceListings } from "../src/lib/db";
import { csvListingAdapter, matchListings, sampleListingAdapter, type ListingAdapter } from "../src/lib/ingest/listings";

function arg(name: string) {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes("=") ? hit.split("=").slice(1).join("=") : "true";
}

function pickAdapter(): ListingAdapter {
  const csv = arg("csv") ?? process.env.LISTINGS_CSV;
  if (csv) return csvListingAdapter(csv, arg("source") ?? "csv");
  if (arg("sample") === "true") return sampleListingAdapter();
  throw new Error("--csv=<파일> 또는 --sample 중 하나를 지정하세요.");
}

async function main() {
  const adapter = pickAdapter();
  const db = openDb();
  const records = await adapter.load();
  const { matched, unmatched } = matchListings(db, records);
  replaceListings(db, adapter.source, matched, arg("replace-all") === "true");
  console.log(`호가 ${records.length}건 중 ${matched.length}건 매칭 → ${dbPath()} (source=${adapter.source})`);
  if (unmatched.length) {
    console.warn(`매칭 실패 ${unmatched.length}건 (앞 10건):`);
    for (const r of unmatched.slice(0, 10)) {
      console.warn(`  - ${r.complexKey ?? r.kaptCode ?? `${r.sigungu ?? "?"} ${r.complexName ?? "?"}`} ${r.area}㎡ ${r.askingPrice}만`);
    }
  }
  db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
