import { XMLParser } from "fast-xml-parser";

const xml = new XMLParser({ ignoreAttributes: true, parseTagValue: false, trimValues: true });

export type ApiBody = { items: Record<string, unknown>[]; item?: Record<string, unknown>; totalCount: number };

function withServiceKey(url: string, serviceKey: string, params: Record<string, string | number>) {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  // data.go.kr 은 "인코딩 키"(이미 %가 포함된 값)와 "디코딩 키"를 모두 발급합니다.
  const key = serviceKey.includes("%") ? serviceKey : encodeURIComponent(serviceKey);
  return `${url}?serviceKey=${key}&${qs}`;
}

// data.go.kr 은 계정별 초당 요청 수를 제한해 초과 시 HTTP 429 를 돌려줍니다.
const MIN_INTERVAL_MS = Number(process.env.DATA_GO_KR_MIN_INTERVAL_MS ?? 150);
let nextSlot = 0;

async function throttle() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_INTERVAL_MS;
  if (wait) await new Promise((r) => setTimeout(r, wait));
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
      await throttle();
      const res = await fetch(full, {
        headers: { Accept: "application/json, application/xml" },
        signal: AbortSignal.timeout(30_000),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      const doc = text.trim().startsWith("{") ? JSON.parse(text) : xml.parse(text);
      if (doc.OpenAPI_ServiceResponse) {
        const h = doc.OpenAPI_ServiceResponse.cmmMsgHeader;
        throw new Error(`API 오류 ${h?.returnReasonCode}: ${h?.returnAuthMsg ?? h?.errMsg}`);
      }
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
      if (attempt < retries) await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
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
