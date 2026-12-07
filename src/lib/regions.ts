/**
 * 지역 다중 선택 토큰. URL 쿼리 `regions` 에 쉼표로 이어 붙여 저장합니다.
 *   "서울특별시"                 시/도 전체
 *   "서울특별시|강남구"          시/군/구
 *   "서울특별시|강남구|대치동"   읍/면/동
 * 시/도를 포함하므로 서울·인천의 "중구"처럼 이름이 같은 구도 구분됩니다.
 */
export type RegionToken = { sido: string; sigungu?: string; dong?: string };

const SEP = "|";

export function parseRegions(value: string | null | undefined): RegionToken[] {
  if (!value) return [];
  const seen = new Set<string>();
  const out: RegionToken[] = [];
  for (const raw of value.split(",")) {
    const [sido, sigungu, dong] = raw.split(SEP).map((s) => s.trim());
    if (!sido) continue;
    const t: RegionToken = { sido, ...(sigungu ? { sigungu } : {}), ...(sigungu && dong ? { dong } : {}) };
    const key = regionKey(t);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(t);
    }
  }
  return out;
}

export function regionKey(t: RegionToken) {
  return [t.sido, t.sigungu, t.dong].filter(Boolean).join(SEP);
}

export function serializeRegions(tokens: RegionToken[]) {
  return tokens.map(regionKey).join(",");
}

/** a 가 b 를 포함하는지(같거나 상위 지역인지) */
export function regionContains(a: RegionToken, b: RegionToken) {
  if (a.sido !== b.sido) return false;
  if (!a.sigungu) return true;
  if (a.sigungu !== b.sigungu) return false;
  return !a.dong || a.dong === b.dong;
}

/** 선택 토글. 상위 지역을 고르면 그 아래 선택은 지우고, 이미 상위가 선택돼 있으면 하위 선택은 무시합니다. */
export function toggleRegion(tokens: RegionToken[], t: RegionToken): RegionToken[] {
  const key = regionKey(t);
  if (tokens.some((x) => regionKey(x) === key)) return tokens.filter((x) => regionKey(x) !== key);
  if (tokens.some((x) => regionContains(x, t))) return tokens;
  return [...tokens.filter((x) => !regionContains(t, x)), t];
}

export function regionLabel(t: RegionToken) {
  const sido = t.sido.replace(/특별시|광역시/, "");
  if (!t.sigungu) return `${sido} 전체`;
  return t.dong ? `${t.sigungu} ${t.dong}` : `${sido} ${t.sigungu}`;
}

/** 이전 단일 선택 URL(sido/sigungu/dong)을 토큰으로 변환 */
export function legacyRegion(sido?: string | null, sigungu?: string | null, dong?: string | null): RegionToken[] {
  return sido ? [{ sido, ...(sigungu ? { sigungu } : {}), ...(sigungu && dong ? { dong } : {}) }] : [];
}
