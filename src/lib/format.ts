/** 만원 단위 금액을 "25억 3,000" 형태로 */
export function formatPrice(manwon: number | null | undefined) {
  if (manwon == null) return "-";
  const v = Math.round(manwon);
  const eok = Math.floor(v / 10000);
  const rest = v % 10000;
  if (eok === 0) return `${rest.toLocaleString("ko-KR")}만`;
  return rest ? `${eok}억 ${rest.toLocaleString("ko-KR")}` : `${eok}억`;
}

/** 지도 마커용 짧은 표기: 25.3억 / 8,500만 */
export function formatPriceShort(manwon: number | null | undefined) {
  if (manwon == null) return "-";
  if (manwon >= 10000) return `${(manwon / 10000).toFixed(1).replace(/\.0$/, "")}억`;
  return `${Math.round(manwon).toLocaleString("ko-KR")}만`;
}

/** 호가 범위: "24억~26.5억" (같으면 하나만) */
export function formatAskRange(min: number | null | undefined, max: number | null | undefined) {
  if (min == null) return "-";
  return max == null || max === min ? formatPrice(min) : `${formatPrice(min)}~${formatPrice(max)}`;
}

/** 호가-실거래 괴리: "+5.2%" */
export function formatGap(pct: number | null | undefined) {
  if (pct == null) return "-";
  const v = Math.round(pct * 10) / 10;
  return `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
}

/** 호가가 실거래보다 높으면 빨강, 낮으면 파랑 (한국 시세 표기 관례) */
export function gapClass(pct: number | null | undefined) {
  if (pct == null) return "text-gray-400";
  if (pct >= 0.5) return "text-rose-600";
  if (pct <= -0.5) return "text-blue-600";
  return "text-gray-600";
}

/** 시장에서 부르는 "평형"은 공급면적 기준이라, 전용면적에 전용률 75%를 가정해 환산한 대략값입니다. */
const EXCLUSIVE_RATIO = 0.75;
export const toPyeongType = (exclusiveM2: number) => Math.round(exclusiveM2 / EXCLUSIVE_RATIO / 3.3058);

export const formatM2 = (m2: number) => `${m2.toFixed(1).replace(/\.0$/, "")}㎡`;

/** 전용면적 표기: "84.9㎡ (34평형)". withPrefix면 앞에 "전용 "을 붙입니다. */
export function formatArea(m2: number | null | undefined, withPrefix = false) {
  if (m2 == null) return "-";
  return `${withPrefix ? "전용 " : ""}${formatM2(m2)} (${toPyeongType(m2)}평형)`;
}

/** 평형 타입(전용면적 정수부) 표기: "84㎡" */
export const formatType = (t: number | null | undefined) => (t == null ? "-" : `${t}㎡`);

/** 금액 차이의 크기만: "0.4억" / "3,500만" */
export function formatDiff(manwon: number) {
  const v = Math.abs(manwon);
  if (v >= 10000) return `${(v / 10000).toFixed(1).replace(/\.0$/, "")}억`;
  return `${(Math.round(v / 100) * 100).toLocaleString("ko-KR")}만`;
}

/** 가격 − 예산. 음수면 예산 안(여유), 양수면 초과 */
export function budgetDiffLabel(price: number, budget: number) {
  const d = price - budget;
  return d <= 0 ? { text: `${formatDiff(d)} 여유`, over: false } : { text: `${formatDiff(d)} 초과`, over: true };
}

export const walkMinutes = (m: number) => Math.max(1, Math.round(m / 67));

export function formatDistance(m: number | null | undefined) {
  if (m == null) return "-";
  return `${m.toLocaleString("ko-KR")}m · 도보 ${walkMinutes(m)}분`;
}

export function formatDate(d: string | null | undefined) {
  return d ? d.replaceAll("-", ".") : "-";
}

/** 대표 평형 가격의 근거: "최근 5건 중위" / "1건" / "기간 평균(7건)" */
export function priceBasisLabel(n: number, basis: "recent" | "avg") {
  if (n <= 0) return "";
  if (basis === "avg") return `기간 평균 ${n}건`;
  return n === 1 ? "최근 1건" : `최근 ${n}건 중위`;
}

/** 전용 3.3㎡당 가격 구간별 색상 (만원 기준). 마커의 흰 글자 대비를 위해 700 계열을 씁니다. */
export function pppColor(ppp: number | null | undefined) {
  if (ppp == null) return "#6b7280";
  if (ppp >= 10000) return "#b91c1c";
  if (ppp >= 7000) return "#c2410c";
  if (ppp >= 5000) return "#b45309";
  if (ppp >= 3500) return "#15803d";
  if (ppp >= 2500) return "#0e7490";
  return "#1d4ed8";
}

export const PPP_LEGEND = [
  { label: "1억+", color: "#b91c1c" },
  { label: "7천~1억", color: "#c2410c" },
  { label: "5~7천", color: "#b45309" },
  { label: "3.5~5천", color: "#15803d" },
  { label: "2.5~3.5천", color: "#0e7490" },
  { label: "~2.5천", color: "#1d4ed8" },
  { label: "거래없음", color: "#6b7280" },
];
