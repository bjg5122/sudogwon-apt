import { forbiddenResponse as forbidden, isLocalRequest as isLocal } from "@/lib/localRequest";
import { OllamaControlError, ollamaStatus, startOllama, stopOllama } from "@/lib/ollamaControl";

export async function GET(request: Request) {
  if (!isLocal(request, false)) return forbidden();
  return Response.json(await ollamaStatus());
}

export async function POST(request: Request) {
  if (!isLocal(request, true)) return forbidden();
  let body: { action?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (body.action !== "start" && body.action !== "stop") {
    return Response.json({ error: "action은 start 또는 stop이어야 합니다." }, { status: 400 });
  }
  try {
    return Response.json(body.action === "start" ? await startOllama() : await stopOllama());
  } catch (e) {
    const status = e instanceof OllamaControlError ? e.status : 500;
    return Response.json({ error: (e as Error).message }, { status });
  }
}
