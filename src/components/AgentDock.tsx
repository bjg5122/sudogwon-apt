"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AgentResult, ClientAction } from "@/lib/agent";
import { DEFAULT_BUDGET_INPUT, type BudgetInput } from "@/lib/budget";
import { APPLY_FILTERS_EVENT, OPEN_DETAIL_EVENT, readExplorerFilters } from "@/lib/agentBridge";
import { useCompareIds, useHome } from "@/lib/compare";
import { formatPriceShort, formatType } from "@/lib/format";
import { useStored } from "@/lib/useStored";
import OllamaSwitch from "./OllamaSwitch";
import { filtersToQuery, type FilterState } from "./types";

type Turn =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; result?: AgentResult; error?: boolean };
type Pos = { x: number; y: number };

const NO_TURNS: Turn[] = [];
const NO_IDS: number[] = [];
const NO_POS: Pos | null = null;
const MAX_TURNS = 60;
const SIZE = 64;
const MARGIN = 8;
const PANEL_W = 416;
const EXAMPLES = ["강남3구 84㎡ 20억 이하 역세권", "마포구 2015년 이후 준공 1000세대 이상", "그중에 거래 많은 순으로 5개 비교해줘"];

const subscribeResize = (cb: () => void) => {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
};
const noop = () => () => {};

function clamp(p: Pos, vw: number, vh: number): Pos {
  return {
    x: Math.min(Math.max(MARGIN, p.x), vw - SIZE - MARGIN),
    y: Math.min(Math.max(MARGIN, p.y), vh - SIZE - MARGIN),
  };
}

/** 집 모양 도우미 캐릭터 */
function HouseBuddy({ talking }: { talking: boolean }) {
  return (
    <svg viewBox="0 0 64 64" width={SIZE} height={SIZE} aria-hidden="true" className="drop-shadow-lg">
      <rect x="42" y="8" width="7" height="14" rx="1.5" fill="#4338ca" />
      <path d="M32 6 L60 30 H4 Z" fill="#6366f1" stroke="#4338ca" strokeWidth="2" strokeLinejoin="round" />
      <rect x="10" y="28" width="44" height="30" rx="8" fill="#fef3c7" stroke="#4338ca" strokeWidth="2" />
      <circle cx="24" cy="40" r="3.2" fill="#1f2937" />
      <circle cx="40" cy="40" r="3.2" fill="#1f2937" />
      <circle cx="25" cy="39" r="1" fill="#fff" />
      <circle cx="41" cy="39" r="1" fill="#fff" />
      <circle cx="18" cy="47" r="3" fill="#fca5a5" opacity="0.7" />
      <circle cx="46" cy="47" r="3" fill="#fca5a5" opacity="0.7" />
      {talking ? (
        <ellipse cx="32" cy="49" rx="4" ry="3" fill="#be123c" />
      ) : (
        <path d="M27 47 Q32 52 37 47" fill="none" stroke="#1f2937" strokeWidth="2" strokeLinecap="round" />
      )}
    </svg>
  );
}

export default function AgentDock() {
  const router = useRouter();
  const pathname = usePathname();
  const { setIds } = useCompareIds();
  const { home, setHome } = useHome();
  const [, setFavoriteIds] = useStored<number[]>("sudogwon-apt:favorites", NO_IDS);
  const [, setBudgetInput] = useStored<BudgetInput>("sudogwon-apt:budget", DEFAULT_BUDGET_INPUT);
  const [turns, setTurns] = useStored<Turn[]>("sudogwon-apt:agent-chat", NO_TURNS);
  const [open, setOpen] = useStored<boolean>("sudogwon-apt:agent-open", false);
  const [savedPos, setSavedPos] = useStored<Pos | null>("sudogwon-apt:agent-pos", NO_POS);
  const [livePos, setLivePos] = useState<Pos | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ dx: number; dy: number; sx: number; sy: number; moved: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const vw = useSyncExternalStore(subscribeResize, () => window.innerWidth, () => 1280);
  const vh = useSyncExternalStore(subscribeResize, () => window.innerHeight, () => 800);
  const pos = clamp(livePos ?? savedPos ?? { x: vw - SIZE - 20, y: vh - SIZE - 90 }, vw, vh);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [turns, busy, open]);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, sx: e.clientX, sy: e.clientY, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
    d.moved = true;
    setLivePos(clamp({ x: e.clientX - d.dx, y: e.clientY - d.dy }, vw, vh));
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved) {
      if (livePos) setSavedPos(livePos);
      setLivePos(null);
    } else {
      setOpen((o) => !o);
    }
  };

  const applyFilters = useCallback(
    (f: FilterState) => {
      if (pathname === "/") window.dispatchEvent(new CustomEvent(APPLY_FILTERS_EVENT, { detail: f }));
      else {
        const q = filtersToQuery(f);
        router.push(q ? `/?${q}` : "/");
      }
    },
    [pathname, router],
  );
  const openDetail = (id: number) => {
    if (pathname === "/") window.dispatchEvent(new CustomEvent(OPEN_DETAIL_EVENT, { detail: id }));
    else router.push(`/?complex=${id}`);
  };
  const goCompare = (ids: number[]) => {
    setIds(ids);
    if (pathname !== "/compare") router.push("/compare");
  };

  const runClientAction = (a: ClientAction) => {
    switch (a.type) {
      case "set_home":
        setHome({ id: a.id, name: a.name });
        break;
      case "clear_home":
        setHome(null);
        break;
      case "open_detail":
        openDetail(a.id);
        break;
      case "favorite":
        setFavoriteIds((cur) => (a.remove ? cur.filter((id) => !a.ids.includes(id)) : [...cur, ...a.ids.filter((id) => !cur.includes(id))]));
        break;
      case "set_budget":
        setBudgetInput((cur) => ({ ...DEFAULT_BUDGET_INPUT, ...cur, ...a.input }));
        break;
    }
  };

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || busy) return;
    const next: Turn[] = [...turns, { role: "user" as const, content }].slice(-MAX_TURNS);
    setTurns(next);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.map(({ role, content }) => ({ role, content })), filters: readExplorerFilters(), homeId: home?.id ?? null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      const result = data as AgentResult;
      setTurns((t) => [...t, { role: "assistant" as const, content: result.reply, result }].slice(-MAX_TURNS));
      for (const a of result.clientActions ?? []) runClientAction(a);
      if (result.action === "compare" && result.compareIds.length) goCompare(result.compareIds);
      else if (result.action === "search") applyFilters(result.filters);
    } catch (e) {
      setTurns((t) => [...t, { role: "assistant" as const, content: `답변을 받지 못했습니다. ${(e as Error).message}`, error: true }].slice(-MAX_TURNS));
    } finally {
      setBusy(false);
    }
  };

  if (!mounted) return null;

  const desktop = vw >= 768;
  const panelH = Math.min(560, vh - 2 * MARGIN);
  const panelStyle: React.CSSProperties = desktop
    ? {
        width: PANEL_W,
        height: panelH,
        left:
          pos.x + SIZE / 2 > vw / 2
            ? Math.max(MARGIN, pos.x - PANEL_W - MARGIN)
            : Math.min(vw - PANEL_W - MARGIN, pos.x + SIZE + MARGIN),
        top: Math.min(Math.max(MARGIN, pos.y + SIZE - panelH), vh - panelH - MARGIN),
      }
    : { left: MARGIN, right: MARGIN, bottom: MARGIN, height: Math.min(vh * 0.7, vh - SIZE - 3 * MARGIN) };

  return (
    <>
      {open && (
        <section
          aria-label="집 찾기 도우미 대화"
          style={panelStyle}
          className="fixed z-[2500] flex flex-col rounded-xl border border-gray-200 bg-white shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2">
            <h2 className="text-sm font-bold">집 찾기 도우미</h2>
            <div className="flex items-center gap-1">
              {turns.length > 0 && (
                <button type="button" onClick={() => setTurns([])} className="min-h-8 rounded px-2 text-xs text-gray-500 hover:bg-gray-100">
                  기록 지우기
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} aria-label="대화창 닫기" className="min-h-8 min-w-8 rounded text-gray-600 hover:bg-gray-100">
                ✕
              </button>
            </div>
          </div>
          <OllamaSwitch />

          <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-sm" aria-live="polite">
            {turns.length === 0 && (
              <div className="space-y-2 text-xs text-gray-600">
                <p>
                  원하는 조건을 말로 적으면 목록과 지도에 바로 적용합니다. 이어서 &lsquo;그중에 ~만&rsquo;처럼 좁힐 수 있고, &lsquo;비교해줘&rsquo;라고 하면 비교 페이지로
                  넘어갑니다. 저는 끌어서 원하는 곳으로 옮길 수 있어요.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {EXAMPLES.map((ex) => (
                    <button key={ex} type="button" onClick={() => send(ex)} className="rounded-full border border-indigo-200 px-2.5 py-1 text-indigo-700 hover:bg-indigo-50">
                      {ex}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t, i) =>
              t.role === "user" ? (
                <p key={i} className="ml-auto w-fit max-w-[85%] rounded-lg bg-indigo-600 px-3 py-2 whitespace-pre-wrap text-white">
                  {t.content}
                </p>
              ) : (
                <div key={i} className={`max-w-[95%] rounded-lg px-3 py-2 ${t.error ? "bg-rose-50 text-rose-800" : "bg-gray-100 text-gray-900"}`}>
                  <p className="whitespace-pre-wrap">{t.content}</p>
                  {t.result && t.result.action === "chat" && (t.result.toolsUsed?.length ?? 0) > 0 && (
                    <p className="mt-1 text-[10px] text-gray-400">
                      사용한 도구: {t.result.toolsUsed.join(", ")} · {t.result.provider}
                    </p>
                  )}
                  {t.result && t.result.action !== "chat" && t.result.top.length === 0 && t.result.action === "compare" && (
                    <button
                      type="button"
                      onClick={() => goCompare(t.result!.compareIds)}
                      className="mt-2 min-h-8 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      비교 페이지 열기
                    </button>
                  )}
                  {t.result && t.result.action !== "chat" && t.result.top.length > 0 && (
                    <div className="mt-2 space-y-1.5 text-xs">
                      <p className="font-semibold">
                        {t.result.count >= 3000 ? "3,000개 이상" : `${t.result.count.toLocaleString("ko-KR")}개`} 단지
                        {t.result.unmatchedRegions.length > 0 && (
                          <span className="ml-1 font-normal text-rose-700">(데이터 없는 지역: {t.result.unmatchedRegions.join(", ")})</span>
                        )}
                      </p>
                      <ul className="space-y-0.5">
                        {t.result.top.map((c) => (
                          <li key={c.id}>
                            <button type="button" onClick={() => openDetail(c.id)} className="text-left text-indigo-700 hover:underline">
                              {c.name}
                            </button>
                            <span className="text-gray-500">
                              {" "}
                              {c.sigungu} {c.dong}
                              {c.rep_price != null && ` · ${formatPriceShort(c.rep_price)}`}
                              {c.rep_type != null && ` · ${formatType(c.rep_type)}`}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => applyFilters(t.result!.filters)}
                          className="min-h-8 rounded-md border border-indigo-200 bg-white px-2.5 font-semibold text-indigo-700 hover:bg-indigo-50"
                        >
                          이 조건으로 목록 보기
                        </button>
                        {t.result.top.length > 1 && (
                          <button
                            type="button"
                            onClick={() => goCompare(t.result!.compareIds.length ? t.result!.compareIds : t.result!.top.map((c) => c.id))}
                            className="min-h-8 rounded-md bg-emerald-600 px-2.5 font-semibold text-white hover:bg-emerald-700"
                          >
                            비교 페이지로
                          </button>
                        )}
                      </div>
                      <p className="text-[10px] text-gray-400">
                        {(t.result.toolsUsed?.length ?? 0) > 0 && `사용한 도구: ${t.result.toolsUsed.join(", ")} · `}
                        {t.result.provider}
                      </p>
                    </div>
                  )}
                </div>
              ),
            )}
            {busy && <p className="w-fit rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-500">조건을 읽는 중…</p>}
          </div>

          <form
            className="flex gap-2 border-t border-gray-100 p-2"
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <label htmlFor="agent-input" className="sr-only">
              조건 입력
            </label>
            <textarea
              id="agent-input"
              ref={inputRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder="예: 송파구 30평대 15억 이하, 역 10분 거리"
              className="min-h-11 flex-1 resize-none rounded-md border border-gray-300 px-2 py-1.5 text-sm"
            />
            <button type="submit" disabled={busy || !input.trim()} className="min-h-11 rounded-md bg-indigo-600 px-3 text-sm font-semibold text-white disabled:opacity-40">
              보내기
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
          setLivePos(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
        aria-label={open ? "집 찾기 도우미 닫기" : "집 찾기 도우미와 대화하기"}
        aria-expanded={open}
        title="눌러서 대화 · 끌어서 이동"
        style={{ left: pos.x, top: pos.y, width: SIZE, height: SIZE }}
        className={`fixed z-[2600] touch-none select-none rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-indigo-500 ${
          livePos ? "scale-110 cursor-grabbing" : "cursor-grab hover:scale-105"
        }`}
      >
        <HouseBuddy talking={busy} />
        {!open && turns.length === 0 && (
          <span className="pointer-events-none absolute -top-7 right-0 rounded-full bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-white shadow">
            집 찾아줄까요?
          </span>
        )}
      </button>
    </>
  );
}
