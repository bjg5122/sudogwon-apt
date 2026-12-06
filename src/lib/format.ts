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

export const toPyeong = (m2: number) => m2 / 3.3058;

export function formatArea(m2: number | null | undefined) {
  if (m2 == null) return "-";
  return `${m2.toFixed(1).replace(/\.0$/, "")}㎡(${toPyeong(m2).toFixed(0)}평)`;
}

export function formatDistance(m: number | null | undefined) {
  if (m == null) return "-";
  const walk = Math.max(1, Math.round(m / 67));
  return `${m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${m}m`} · 도보 ${walk}분`;
}

export function formatDate(d: string | null | undefined) {
  return d ? d.replaceAll("-", ".") : "-";
}

/** 전용 3.3㎡당 가격 구간별 색상 (만원 기준) */
export function pppColor(ppp: number | null | undefined) {
  if (ppp == null) return "#9ca3af";
  if (ppp >= 10000) return "#b91c1c";
  if (ppp >= 7000) return "#ea580c";
  if (ppp >= 5000) return "#d97706";
  if (ppp >= 3500) return "#16a34a";
  if (ppp >= 2500) return "#0891b2";
  return "#2563eb";
}

export const PPP_LEGEND = [
  { label: "1억+", color: "#b91c1c" },
  { label: "7천~1억", color: "#ea580c" },
  { label: "5~7천", color: "#d97706" },
  { label: "3.5~5천", color: "#16a34a" },
  { label: "2.5~3.5천", color: "#0891b2" },
  { label: "~2.5천", color: "#2563eb" },
  { label: "거래없음", color: "#9ca3af" },
];
