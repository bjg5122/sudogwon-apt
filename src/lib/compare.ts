"use client";

import { useCallback } from "react";
import { useStored } from "./useStored";

export const MAX_COMPARE = 10;

export type Home = { id: number; name: string };

const NO_IDS: number[] = [];
const NO_HOME: Home | null = null;

/** 비교 목록. 탐색 화면과 비교 페이지가 같은 저장소를 씁니다. */
export function useCompareIds() {
  const [ids, setIds] = useStored<number[]>("sudogwon-apt:compare", NO_IDS);
  const toggle = useCallback(
    (id: number) => setIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= MAX_COMPARE ? cur : [...cur, id])),
    [setIds],
  );
  const add = useCallback(
    (id: number) => setIds((cur) => (cur.includes(id) || cur.length >= MAX_COMPARE ? cur : [...cur, id])),
    [setIds],
  );
  return { ids, setIds, toggle, add };
}

/** 우리집으로 등록한 단지 하나 */
export function useHome() {
  const [home, setHome] = useStored<Home | null>("sudogwon-apt:home", NO_HOME);
  return { home, setHome };
}
