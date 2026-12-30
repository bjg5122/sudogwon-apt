"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Status = {
  status: "idle" | "running" | "done" | "failed";
  running: boolean;
  canRun: boolean;
  trigger?: "manual" | "auto" | "cli";
  startedAt?: string;
  finishedAt?: string;
  lastSuccessAt: string | null;
  warnings: string[];
  error?: string;
  summary?: { complexes: number; trades: number; basicFilled: number; geocoded: number; basicMissing: number };
};

const fmt = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const fmtTime = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" });
const TRIGGER: Record<string, string> = { manual: "직접 실행", auto: "자동 실행", cli: "명령어 실행" };

/** 마지막 데이터 업데이트 시각과 진행 상태를 보여 주고, 이 컴퓨터에서는 업데이트를 실행합니다. */
export default function DataUpdate() {
  const [s, setS] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [justDone, setJustDone] = useState(false);
  const wasRunning = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/data-update", { cache: "no-store" });
      const data = (await res.json()) as Status;
      if (wasRunning.current && !data.running && data.status === "done") setJustDone(true);
      wasRunning.current = data.running;
      setS(data);
    } catch {}
  }, []);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, s?.running ? 5_000 : 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh, s?.running]);

  const run = async () => {
    setError(null);
    setJustDone(false);
    try {
      const res = await fetch("/api/data-update", { method: "POST" });
      const data = await res.json();
      if (res.status === 403) throw new Error(data.error);
      if (res.status === 409) setError(data.reason ?? "이미 업데이트 중입니다.");
      wasRunning.current = true;
      if (res.status === 202) setS((prev) => ({ ...(prev ?? data), ...data, running: true, startedAt: new Date().toISOString() }));
      else setS((prev) => ({ ...(prev ?? data), ...data }));
    } catch (e) {
      setError((e as Error).message || "업데이트를 시작하지 못했습니다.");
    }
  };

  if (!s) return null;
  const failed = s.status === "failed" && !s.running;
  const notices = s.running ? [] : s.warnings;

  return (
    <div className="relative flex shrink-0 items-center gap-2 text-xs">
      <div className="hidden min-w-0 flex-col items-end leading-tight sm:flex" aria-live="polite">
        {s.running ? (
          <span className="flex items-center gap-1.5 font-medium text-indigo-700">
            <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-indigo-500" />
            데이터 업데이트 중…
            {s.startedAt && <span className="font-normal text-gray-500">({fmtTime.format(new Date(s.startedAt))} 시작)</span>}
          </span>
        ) : (
          <span className="text-gray-600">
            마지막 업데이트: {s.lastSuccessAt ? `${fmt.format(new Date(s.lastSuccessAt))} (한국 시간)` : "기록 없음"}
          </span>
        )}
        {failed && <span className="text-rose-700">업데이트 실패 — 자세한 내용은 안내를 눌러 보세요</span>}
        {justDone && !s.running && (
          <span className="text-emerald-700">
            새 데이터가 반영되었습니다.{" "}
            <button type="button" className="font-semibold underline" onClick={() => location.reload()}>
              화면 새로 고침
            </button>
          </span>
        )}
      </div>
      {(failed || notices.length > 0 || error) && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls="data-update-notices"
          onClick={() => setOpen((v) => !v)}
          className={`min-h-8 whitespace-nowrap rounded-md border px-2 font-medium ${
            failed || error ? "border-rose-300 bg-rose-50 text-rose-800" : "border-amber-300 bg-amber-50 text-amber-900"
          }`}
        >
          안내 {(failed ? 1 : 0) + notices.length + (error ? 1 : 0)}건
        </button>
      )}
      {s.canRun && (
        <button
          type="button"
          onClick={run}
          disabled={s.running}
          title="실거래가·단지 목록·기본정보(하루 한도 안에서 이어 받기)·좌표(카카오 키가 있을 때)를 새로 받습니다."
          className="min-h-8 whitespace-nowrap rounded-md bg-indigo-600 px-2.5 font-semibold text-white hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-wait disabled:bg-indigo-300"
        >
          {s.running ? "업데이트 중…" : "데이터 업데이트"}
        </button>
      )}
      {open && (
        <div
          id="data-update-notices"
          className="absolute top-full right-0 z-[2000] mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-lg border border-gray-200 bg-white p-3 text-[13px] leading-relaxed text-gray-800 shadow-lg"
        >
          <p className="mb-1.5 text-xs text-gray-500 sm:hidden">
            마지막 업데이트: {s.lastSuccessAt ? `${fmt.format(new Date(s.lastSuccessAt))} (한국 시간)` : "기록 없음"}
          </p>
          <ul className="list-disc space-y-1.5 pl-4">
            {error && <li className="text-rose-700">{error}</li>}
            {failed && <li className="text-rose-700">{s.error ?? "업데이트에 실패했습니다."}</li>}
            {notices.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          {s.finishedAt && (
            <p className="mt-2 text-xs text-gray-500">
              {fmt.format(new Date(s.finishedAt))} {s.trigger ? TRIGGER[s.trigger] : ""}
              {s.status === "done" &&
                s.summary &&
                ` · 단지 ${s.summary.complexes.toLocaleString("ko-KR")}개 · 거래 ${s.summary.trades.toLocaleString("ko-KR")}건 · 기본정보 ${s.summary.basicFilled.toLocaleString("ko-KR")}개 · 좌표 ${s.summary.geocoded.toLocaleString("ko-KR")}개`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
