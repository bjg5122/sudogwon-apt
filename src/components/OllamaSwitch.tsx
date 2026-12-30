"use client";

import { useCallback, useEffect, useState } from "react";

type Phase = "checking" | "on" | "off" | "starting" | "stopping" | "blocked";

const LABEL: Record<Phase, string> = {
  checking: "확인 중…",
  on: "켜짐",
  off: "꺼짐",
  starting: "켜는 중…",
  stopping: "끄는 중…",
  blocked: "이 컴퓨터에서만 조작 가능",
};

const DOT: Record<Phase, string> = {
  checking: "bg-gray-300",
  on: "bg-emerald-500",
  off: "bg-gray-400",
  starting: "bg-amber-400 animate-pulse",
  stopping: "bg-amber-400 animate-pulse",
  blocked: "bg-gray-300",
};

const POLL_MS = 15_000;

/** 로컬 대화 모델(올라마) 서버의 상태를 보여 주고 켜고 끕니다. */
export default function OllamaSwitch() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [version, setVersion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/ollama", { cache: "no-store" });
      if (res.status === 403) return setPhase("blocked");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setVersion(data.version);
      setPhase((p) => (p === "starting" || p === "stopping" ? p : data.running ? "on" : "off"));
    } catch {
      setPhase((p) => (p === "starting" || p === "stopping" ? p : "off"));
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh]);

  const toggle = async () => {
    if (phase !== "on" && phase !== "off") return;
    const action = phase === "on" ? "stop" : "start";
    setPhase(action === "start" ? "starting" : "stopping");
    setError(null);
    try {
      const res = await fetch("/api/ollama", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setVersion(data.version);
      setPhase(data.running ? "on" : "off");
      if (action === "start" && !data.running) setError("켜지지 않았습니다. 잠시 후 다시 시도해 주세요.");
      if (action === "stop" && data.running) setError("꺼지지 않았습니다. 잠시 후 다시 시도해 주세요.");
    } catch (e) {
      setError(`${action === "start" ? "켜기" : "끄기"} 실패: ${(e as Error).message}`);
      setPhase("checking");
      refresh();
    }
  };

  const on = phase === "on" || phase === "stopping";
  const disabled = phase !== "on" && phase !== "off";

  return (
    <div className="border-b border-gray-100 bg-gray-50 px-3 py-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-gray-700">
          <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT[phase]}`} />
          <span className="font-semibold">로컬 모델(올라마)</span>
          <span aria-live="polite" className={phase === "on" ? "text-emerald-700" : "text-gray-500"}>
            {LABEL[phase]}
            {phase === "on" && version ? ` · ${version}` : ""}
          </span>
        </span>
        {phase !== "blocked" && (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label="로컬 모델 켜기·끄기"
            disabled={disabled}
            onClick={toggle}
            title={on ? "눌러서 끄기" : "눌러서 켜기"}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-wait disabled:opacity-60 ${
              on ? "bg-emerald-500" : "bg-gray-300"
            }`}
          >
            <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : "translate-x-0.5"}`} />
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-rose-700">
          {error}
        </p>
      )}
      {phase === "off" && !error && <p className="mt-0.5 text-[11px] text-gray-500">제미나이가 안 될 때 대신 답하는 모델입니다. 꺼져 있으면 대신 답하지 못합니다.</p>}
    </div>
  );
}
