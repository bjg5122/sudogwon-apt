import { getUpdateStatus, maybeAutoUpdate, startUpdate } from "@/lib/dataUpdate";
import { getDb } from "@/lib/db";
import { forbiddenResponse, isLocalRequest } from "@/lib/localRequest";

function status(request: Request) {
  const s = getUpdateStatus();
  // 업데이트 기록이 생기기 전에 적재한 DB 는 적재 시각을 마지막 업데이트로 보여 줍니다.
  const ingestedAt = (getDb().prepare("SELECT value FROM meta WHERE key = 'ingested_at'").get() as { value: string } | undefined)?.value;
  return { ...s, lastSuccessAt: s.lastSuccessAt ?? ingestedAt ?? null, canRun: isLocalRequest(request, false) };
}

export async function GET(request: Request) {
  maybeAutoUpdate();
  return Response.json(status(request));
}

export async function POST(request: Request) {
  if (!isLocalRequest(request, true)) return forbiddenResponse();
  const result = startUpdate("manual");
  return Response.json({ ...status(request), ...result }, { status: result.started ? 202 : 409 });
}
