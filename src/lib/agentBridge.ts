"use client";

import { DEFAULT_FILTERS, type FilterState } from "@/components/types";

/**
 * 대화 도우미는 레이아웃에 있어 모든 페이지에 떠 있고, 탐색 화면과는 이벤트로 주고받습니다.
 * 탐색 화면이 마지막으로 쓴 필터를 저장해 두어 비교 페이지에서도 대화 맥락으로 씁니다.
 */
const FILTERS_KEY = "sudogwon-apt:explorer-filters";
export const APPLY_FILTERS_EVENT = "sudogwon-apt:agent-apply-filters";
export const OPEN_DETAIL_EVENT = "sudogwon-apt:agent-open-detail";

export function publishExplorerFilters(f: FilterState) {
  try {
    window.localStorage.setItem(FILTERS_KEY, JSON.stringify(f));
  } catch {}
}

export function readExplorerFilters(): FilterState {
  try {
    const raw = window.localStorage.getItem(FILTERS_KEY);
    if (raw) return { ...DEFAULT_FILTERS, ...(JSON.parse(raw) as Partial<FilterState>) };
  } catch {}
  return DEFAULT_FILTERS;
}
