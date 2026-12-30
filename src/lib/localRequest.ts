const LOOPBACK_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const hostname = (hostPort: string) => hostPort.replace(/:\d+$/, "").toLowerCase();

/**
 * 이 컴퓨터에서 온 요청만 허용합니다. Next.js는 접속한 소켓의 주소를 x-forwarded-for에 넣지만 클라이언트가 보낸 값이
 * 있으면 그대로 두므로, Host와 Origin도 함께 확인해 다른 사이트의 페이지나 다른 기기에서 보낸 요청을 막습니다.
 */
export function isLocalRequest(request: Request, write: boolean) {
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

export const forbiddenResponse = () =>
  Response.json({ error: "이 기능은 이 컴퓨터(localhost)에서 연 화면에서만 쓸 수 있습니다." }, { status: 403 });
