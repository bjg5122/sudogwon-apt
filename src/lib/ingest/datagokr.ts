import { XMLParser } from "fast-xml-parser";

const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });

export type ApiBody = { items: Record<string, unknown>[]; item?: Record<string, unknown>; totalCount: number };

function withServiceKey(url: string, serviceKey: string, params: Record<string, string | number>) {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  // data.go.kr 은 "인코딩 키"(이미 %가 포함된 값)와 "디코딩 키"를 모두 발급합니다.
  const key = serviceKey.includes("%") ? serviceKey : encodeURIComponent(serviceKey);
  return `${url}?serviceKey=${key}&${qs}`;
}

/** 게이트웨이 단의 인증·서비스 오류(키 미등록, 폐기된 서비스 등). 재시도해도 결과가 같습니다. */
class GatewayError extends Error {}

function parseDoc(text: string) {
  const t = text.trim();
  if (t.startsWith("{")) return JSON.parse(t);
  if (t.startsWith("<")) return xml.parse(t);
  return null;
}

function toArray<T>(v: T | T[] | undefined | null): T[] {
  if (v == null || (v as unknown) === "") return [];
  return Array.isArray(v) ? v : [v];
}

/** data.go.kr 공공데이터 API 호출. XML/JSON 응답을 모두 처리합니다. */
export async function callDataGoKr(
  url: string,
  serviceKey: string,
  params: Record<string, string | number>,
  retries = 3,
): Promise<ApiBody> {
  const full = withServiceKey(url, serviceKey, params);
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(full, { headers: { Accept: "application/json, application/xml" } });
      const text = await res.text();
      let doc;
      try {
        doc = parseDoc(text);
      } catch {
        doc = null;
      }
      // 게이트웨이 오류는 HTTP 4xx 와 함께 오므로 상태 코드보다 먼저 확인합니다.
      if (doc?.OpenAPI_ServiceResponse) {
        const h = doc.OpenAPI_ServiceResponse.cmmMsgHeader;
        throw new GatewayError(
          `API 오류 ${h?.returnReasonCode} ${h?.errMsg}: ${h?.returnAuthMsg} (${url.replace(/\?.*$/, "")})`,
        );
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      if (!doc) throw new Error(`알 수 없는 응답: ${text.slice(0, 200)}`);
      const response = doc.response ?? doc;
      const header = response.header ?? {};
      const code = String(header.resultCode ?? "00");
      if (!["00", "000", "0"].includes(code)) {
        throw new Error(`API 오류 ${code}: ${header.resultMsg}`);
      }
      const body = response.body ?? {};
      const rawItems = body.items?.item ?? body.items;
      const items = toArray(rawItems as Record<string, unknown> | Record<string, unknown>[]);
      return {
        items: items.filter((x) => x && typeof x === "object"),
        item: body.item,
        totalCount: Number(body.totalCount ?? items.length),
      };
    } catch (err) {
      lastErr = err;
      if (err instanceof GatewayError) break;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw lastErr;
}

export async function callAllPages(
  url: string,
  serviceKey: string,
  params: Record<string, string | number>,
  numOfRows = 1000,
) {
  const all: Record<string, unknown>[] = [];
  for (let pageNo = 1; ; pageNo++) {
    const { items, totalCount } = await callDataGoKr(url, serviceKey, { ...params, pageNo, numOfRows });
    all.push(...items);
    if (items.length === 0 || all.length >= totalCount) break;
  }
  return all;
}
