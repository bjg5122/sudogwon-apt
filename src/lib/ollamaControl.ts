import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

const OLLAMA_BIN = path.join(os.homedir(), ".local", "ollama", "ollama");
const LOG_FILE = path.join(os.homedir(), "Library", "Logs", "ollama-web.log");
const HOST = "127.0.0.1";

function port() {
  const p = Number(process.env.OLLAMA_PORT ?? 11434);
  return Number.isInteger(p) && p >= 1024 && p <= 65535 ? p : 11434;
}

export type OllamaStatus = { running: boolean; version: string | null; pids: number[]; installed: boolean };

async function version(): Promise<string | null> {
  try {
    const res = await fetch(`http://${HOST}:${port()}/api/version`, { signal: AbortSignal.timeout(2000), cache: "no-store" });
    if (!res.ok) return null;
    return ((await res.json()) as { version?: string }).version ?? "";
  } catch {
    return null;
  }
}

/** 올라마 포트에서 대기 중이면서 실행 파일이 OLLAMA_BIN인 프로세스만 고릅니다. */
async function ollamaPids(): Promise<number[]> {
  let out = "";
  try {
    ({ stdout: out } = await run("/usr/sbin/lsof", ["-nP", "-t", `-iTCP@${HOST}:${port()}`, "-sTCP:LISTEN"]));
  } catch {
    return [];
  }
  const pids: number[] = [];
  for (const pid of out.split("\n").map(Number).filter((n) => Number.isInteger(n) && n > 1)) {
    try {
      const { stdout } = await run("/bin/ps", ["-o", "comm=", "-p", String(pid)]);
      if (stdout.trim() === OLLAMA_BIN) pids.push(pid);
    } catch {}
  }
  return pids;
}

export async function ollamaStatus(): Promise<OllamaStatus> {
  const [v, pids] = await Promise.all([version(), ollamaPids()]);
  return { running: v !== null, version: v, pids, installed: fs.existsSync(OLLAMA_BIN) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(check: () => Promise<boolean>, timeoutMs: number) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await check()) return true;
    await sleep(500);
  }
  return false;
}

let busy = false;

export class OllamaControlError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  if (busy) throw new OllamaControlError("다른 켜기·끄기 요청을 처리하는 중입니다. 잠시 후 다시 시도해 주세요.", 409);
  busy = true;
  try {
    return await fn();
  } finally {
    busy = false;
  }
}

export function startOllama() {
  return exclusive(async () => {
    const before = await ollamaStatus();
    if (before.running) return before;
    if (!before.installed) throw new OllamaControlError(`올라마 실행 파일이 없습니다: ${OLLAMA_BIN}`, 500);

    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    const log = fs.openSync(LOG_FILE, "a");
    fs.writeSync(log, `\n=== ${new Date().toISOString()} 웹 화면에서 켜기 ===\n`);
    // 앱의 비밀 값이 올라마로 넘어가지 않도록 필요한 환경 변수만 골라 넘깁니다.
    const child = spawn(OLLAMA_BIN, ["serve"], {
      detached: true,
      stdio: ["ignore", log, log],
      cwd: os.homedir(),
      env: {
        HOME: os.homedir(),
        PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
        TMPDIR: os.tmpdir(),
        LANG: process.env.LANG ?? "ko_KR.UTF-8",
        OLLAMA_HOST: `${HOST}:${port()}`,
        OLLAMA_KEEP_ALIVE: "30m",
        NODE_ENV: "production",
      },
    });
    child.unref();
    fs.closeSync(log);

    if (!(await waitFor(async () => (await version()) !== null, 20_000))) {
      throw new OllamaControlError(`올라마가 20초 안에 응답하지 않습니다. 기록 파일을 확인해 주세요: ${LOG_FILE}`, 504);
    }
    return ollamaStatus();
  });
}

export function stopOllama() {
  return exclusive(async () => {
    const pids = await ollamaPids();
    if (!pids.length) {
      const s = await ollamaStatus();
      if (s.running) throw new OllamaControlError("올라마 포트를 다른 프로그램이 쓰고 있어 끄지 않았습니다.", 409);
      return s;
    }
    for (const pid of pids) process.kill(pid, "SIGTERM");
    const alive = (pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    if (!(await waitFor(async () => !pids.some(alive), 10_000))) {
      for (const pid of pids.filter(alive)) process.kill(pid, "SIGKILL");
      await waitFor(async () => !pids.some(alive), 3_000);
    }
    return ollamaStatus();
  });
}
