import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dbPath } from "./db";

export type UpdateTrigger = "manual" | "auto" | "cli";

export type UpdateSummary = {
  complexes: number;
  trades: number;
  basicFilled: number;
  geocoded: number;
  basicMissing: number;
};

export type UpdateState = {
  status: "idle" | "running" | "done" | "failed";
  trigger?: UpdateTrigger;
  startedAt?: string;
  finishedAt?: string;
  lastSuccessAt?: string;
  warnings: string[];
  error?: string;
  summary?: UpdateSummary;
};

const dataDir = () => path.dirname(dbPath());
const stateFile = () => path.join(dataDir(), "update-state.json");
const lockFile = () => path.join(dataDir(), "update.lock");

export const kstDate = (d: Date | string = new Date()) =>
  new Date(new Date(d).getTime() + 9 * 3600_000).toISOString().slice(0, 10);

export function readUpdateState(): UpdateState {
  try {
    return { warnings: [], ...JSON.parse(fs.readFileSync(stateFile(), "utf8")) };
  } catch {
    return { status: "idle", warnings: [] };
  }
}

export function writeUpdateState(patch: Partial<UpdateState>) {
  const next = { ...readUpdateState(), ...patch };
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = `${stateFile()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
  fs.renameSync(tmp, stateFile());
  return next;
}

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function lockOwner(): number | null {
  try {
    const pid = Number(fs.readFileSync(lockFile(), "utf8").trim());
    return Number.isInteger(pid) && pid > 1 && alive(pid) ? pid : null;
  } catch {
    return null;
  }
}

export const isUpdateRunning = () => lockOwner() != null;

/** 적재 프로세스가 동시에 두 개 돌지 않도록 잠급니다. 죽은 프로세스가 남긴 잠금은 치웁니다. */
export function acquireUpdateLock(): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(lockFile(), "wx");
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      process.on("exit", releaseUpdateLock);
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (lockOwner() != null) return false;
      fs.rmSync(lockFile(), { force: true });
    }
  }
  return false;
}

export function releaseUpdateLock() {
  try {
    if (Number(fs.readFileSync(lockFile(), "utf8").trim()) === process.pid) fs.rmSync(lockFile(), { force: true });
  } catch {}
}

// 적재 프로세스가 잠금을 잡기 전 몇 초 사이에 버튼이 다시 눌려도 두 번 띄우지 않습니다.
// 개발 서버는 instrumentation 과 라우트를 따로 번들해 모듈이 여러 번 로드되므로 전역에 둡니다.
const shared = globalThis as unknown as { __aptUpdate?: { spawningUntil: number; autoCheckedDate: string | null } };
const mem = (shared.__aptUpdate ??= { spawningUntil: 0, autoCheckedDate: null });

/** 화면에 보여 줄 상태. 잠금 없이 '진행 중'으로 남은 기록은 중단된 것으로 봅니다. */
export function getUpdateStatus() {
  const state = readUpdateState();
  const running = isUpdateRunning() || Date.now() < mem.spawningUntil;
  if (state.status === "running" && !running) {
    return { ...state, status: "failed" as const, error: "업데이트가 도중에 중단되었습니다. 다시 실행해 주세요.", running };
  }
  return { ...state, running };
}

const NODE_BIN = [path.join(os.homedir(), ".local", "node", "bin", "node"), process.execPath].find((p) => fs.existsSync(p))!;
const PASS_ENV = [
  "SQLITE_PATH",
  "INGEST_REGIONS",
  "INGEST_MONTHS",
  "STATIONS_CSV",
  "KAPT_BASIC_DAILY_LIMIT",
  "DATA_GO_KR_MIN_INTERVAL_MS",
  "MOLIT_TRADE_URL",
  "KAPT_LIST_URL",
  "KAPT_BASIC_URL",
];

/**
 * 고정된 적재 명령(scripts/ingest.ts)을 백그라운드로 띄웁니다. 인증키는 적재 프로세스가 .env.local 에서 직접 읽으므로
 * 서버의 환경 변수는 경로 같은 비밀이 아닌 값만 넘깁니다.
 */
export function startUpdate(trigger: Exclude<UpdateTrigger, "cli">): { started: boolean; reason?: string } {
  if (isUpdateRunning() || Date.now() < mem.spawningUntil) return { started: false, reason: "이미 업데이트 중입니다." };
  const cwd = process.cwd();
  const tsxCli = path.join(cwd, "node_modules", "tsx", "dist", "cli.mjs");
  const logDir = path.join(dataDir(), "logs");
  fs.mkdirSync(logDir, { recursive: true });
  const stamp = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const log = fs.openSync(path.join(logDir, `update-${stamp}.log`), "a");
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    HOME: os.homedir(),
    PATH: `${path.dirname(NODE_BIN)}:/usr/bin:/bin:/usr/sbin:/sbin`,
    TMPDIR: os.tmpdir(),
    LANG: process.env.LANG ?? "ko_KR.UTF-8",
  };
  for (const k of PASS_ENV) if (process.env[k]) env[k] = process.env[k];
  const child = spawn(
    NODE_BIN,
    [tsxCli, "--env-file-if-exists=.env.local", "scripts/ingest.ts", `--trigger=${trigger}`],
    { cwd, detached: true, stdio: ["ignore", log, log], env },
  );
  child.unref();
  fs.closeSync(log);
  mem.spawningUntil = Date.now() + 15_000;
  return { started: true };
}


/** 오늘(한국 시간) 아직 성공한 업데이트가 없으면 한 번 실행합니다. 서버 프로세스마다 하루 한 번만 확인합니다. */
export function maybeAutoUpdate() {
  const today = kstDate();
  if (mem.autoCheckedDate === today) return;
  mem.autoCheckedDate = today;
  const { lastSuccessAt } = readUpdateState();
  if (lastSuccessAt && kstDate(lastSuccessAt) === today) return;
  startUpdate("auto");
}
