import { OllamaControlError, ollamaStatus, startOllama, stopOllama } from "@/lib/ollamaControl";

const LOOPBACK_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const hostname = (hostPort: string) => hostPort.replace(/:\d+$/, "").toLowerCase();

/**
 * 이 컴퓨터에서 온 요청만 허용합니다. Next.js는 접속한 소켓의 주소를 x-forwarded-for에 넣지만 클라이언트가 보낸 값이
 * 있으면 그대로 두므로, Host와 Origin도 함께 확인해 다른 사이트의 페이지나 다른 기기에서 보낸 요청을 막습니다.
 */
function isLocal(request: Request, write: boolean) {
  const forwarded = (request.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim());
  if (!forwarded.length || !forwarded.every((ip) => LOOPBACK_IPS.has(ip))) return false;
  if (!LOOPBACK_HOSTS.has(hostname(request.headers.get("host") ?? ""))) return false;
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (!LOOPBACK_HOSTS.has(new URL(origin).hostname.toLowerCase())) return false;
    } catch {
      return false;
    }
  } else if (write) {
    return false;
  }
  return true;
}

const forbidden = () => Response.json({ error: "이 기능은 이 컴퓨터(localhost)에서 연 화면에서만 쓸 수 있습니다." }, { status: 403 });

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
