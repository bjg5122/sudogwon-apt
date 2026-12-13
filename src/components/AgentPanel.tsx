"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { AgentResult } from "@/lib/agent";
import { useCompareIds } from "@/lib/compare";
import { formatPriceShort, formatType } from "@/lib/format";
import type { FilterState } from "./types";

type Turn =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; result?: AgentResult; error?: boolean };

const EXAMPLES = ["강남3구 84㎡ 20억 이하 역세권", "마포구 2015년 이후 준공 1000세대 이상", "그중에 역 가까운 순으로 5개 비교해줘"];

export default function AgentPanel({
  filters,
  onApply,
  onOpenDetail,
}: {
  filters: FilterState;
  onApply: (f: FilterState) => void;
  onOpenDetail: (id: number) => void;
}) {
  const router = useRouter();
  const { setIds } = useCompareIds();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [turns, busy]);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const goCompare = (ids: number[]) => {
    setIds(ids);
    router.push("/compare");
  };

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || busy) return;
    const next: Turn[] = [...turns, { role: "user", content }];
    setTurns(next);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.map(({ role, content }) => ({ role, content })), filters }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      const result = data as AgentResult;
      setTurns((t) => [...t, { role: "assistant", content: result.reply, result }]);
      if (result.action !== "chat") onApply(result.filters);
      if (result.action === "compare" && result.compareIds.length) goCompare(result.compareIds);
    } catch (e) {
      setTurns((t) => [...t, { role: "assistant", content: `답변을 받지 못했습니다. ${(e as Error).message}`, error: true }]);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed right-4 bottom-20 z-[1300] min-h-11 rounded-full bg-indigo-600 px-4 text-sm font-semibold text-white shadow-lg hover:bg-indigo-700 md:bottom-4"
      >
        대화로 찾기
      </button>
    );
  }

  return (
    <section
      aria-label="대화로 단지 찾기"
      className="fixed inset-x-2 bottom-2 z-[1300] flex h-[70dvh] flex-col rounded-xl border border-gray-200 bg-white shadow-2xl md:inset-x-auto md:right-4 md:bottom-4 md:h-[34rem] md:w-[26rem]"
    >
      <div className="flex items-center justify-between border-b border-gray-100 px-3 py-2">
        <h2 className="text-sm font-bold">대화로 단지 찾기</h2>
        <div className="flex items-center gap-1">
          {turns.length > 0 && (
            <button type="button" onClick={() => setTurns([])} className="min-h-8 rounded px-2 text-xs text-gray-500 hover:bg-gray-100">
              새 대화
            </button>
          )}
          <button type="button" onClick={() => setOpen(false)} aria-label="대화창 닫기" className="min-h-8 min-w-8 rounded text-gray-600 hover:bg-gray-100">
            ✕
          </button>
        </div>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-sm" aria-live="polite">
        {turns.length === 0 && (
          <div className="space-y-2 text-xs text-gray-600">
            <p>원하는 조건을 말로 적으면 목록과 지도에 바로 적용합니다. 이어서 &lsquo;그중에 ~만&rsquo;처럼 좁힐 수 있고, &lsquo;비교해줘&rsquo;라고 하면 비교 페이지로 넘어갑니다.</p>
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
            <p key={i} className="ml-auto w-fit max-w-[85%] rounded-lg bg-indigo-600 px-3 py-2 text-white">
              {t.content}
            </p>
          ) : (
            <div key={i} className={`max-w-[95%] rounded-lg px-3 py-2 ${t.error ? "bg-rose-50 text-rose-800" : "bg-gray-100 text-gray-900"}`}>
              <p>{t.content}</p>
              {t.result && t.result.action !== "chat" && (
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
                        <button type="button" onClick={() => onOpenDetail(c.id)} className="text-left text-indigo-700 hover:underline">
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
                  {t.result.top.length > 1 && (
                    <button
                      type="button"
                      onClick={() => goCompare(t.result!.compareIds.length ? t.result!.compareIds : t.result!.top.map((c) => c.id))}
                      className="min-h-8 rounded-md bg-emerald-600 px-2.5 font-semibold text-white hover:bg-emerald-700"
                    >
                      이 단지들 비교 페이지로
                    </button>
                  )}
                  <p className="text-[10px] text-gray-400">{t.result.provider}</p>
                </div>
              )}
            </div>
          ),
        )}
        {busy && <p className="w-fit rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-500">조건을 읽는 중… (로컬 모델은 20~40초 걸릴 수 있습니다)</p>}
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
  );
}
