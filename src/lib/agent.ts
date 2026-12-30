import { DEFAULT_FILTERS, filtersFromParams, filtersToQuery, SORT_KEYS, type FilterState } from "@/components/types";
import { TOOL_DOCS, TOOL_LABELS, matchRegions, resolveComplex, runTool, type ToolCall } from "./agentTools";
import type { BudgetInput } from "./budget";
import { describeForModel, summarizeComplex } from "./complexLookup";
import { getRegions, parseFilters, searchComplexes, type ComplexRow } from "./query";

export type ChatMessage = { role: "user" | "assistant"; content: string };

/** 브라우저에서 실행할 동작 */
export type ClientAction =
  | { type: "set_home"; id: number; name: string }
  | { type: "clear_home" }
  | { type: "open_detail"; id: number }
  | { type: "favorite"; ids: number[]; remove: boolean }
  | { type: "set_budget"; input: Partial<BudgetInput> };

export type AgentResult = {
  reply: string;
  filters: FilterState;
  action: "search" | "compare" | "chat";
  count: number;
  top: Pick<ComplexRow, "id" | "name" | "sigungu" | "dong" | "rep_price" | "rep_type">[];
  compareIds: number[];
  clientActions: ClientAction[];
  toolsUsed: string[];
  provider: string;
  unmatchedRegions: string[];
};

type Plan = {
  reply?: string;
  action?: string;
  tools?: ToolCall[] | null;
  lookup?: string[] | null;
  mode?: string;
  regions?: { sido?: string; sigungu?: string; dong?: string }[] | null;
  filters?: Record<string, unknown> | null;
  compareCount?: number | null;
  targets?: string[] | null;
  remove?: boolean | null;
  budget?: Record<string, unknown> | null;
};

const MAX_TOOL_ROUNDS = 3;

const NUMERIC_FIELDS: { key: keyof FilterState; desc: string }[] = [
  { key: "priceMin", desc: "실거래가 하한, 억 단위 숫자 (예: 9.5)" },
  { key: "priceMax", desc: "실거래가 상한, 억 단위" },
  { key: "askMin", desc: "호가(매물 가격) 하한, 억 단위" },
  { key: "askMax", desc: "호가 상한, 억 단위" },
  { key: "areaMin", desc: "전용면적 하한, ㎡. 소형/59㎡대/20평대=areaMax 60, 국평/84㎡대/30평대=areaMin 60·areaMax 85, 중대형/40평대 이상=areaMin 85" },
  { key: "areaMax", desc: "전용면적 상한, ㎡" },
  { key: "householdsMin", desc: "세대수 하한 (대단지≈1000 이상)" },
  { key: "householdsMax", desc: "세대수 상한" },
  { key: "yearMin", desc: `준공연도 하한, 4자리 (올해 ${new Date().getFullYear()}년 기준 신축≈최근 5년, 준신축≈10년)` },
  { key: "yearMax", desc: "준공연도 상한, 4자리 (구축/재건축 기대≈30년 이상 전)" },
  { key: "stationMax", desc: "가장 가까운 지하철역까지 직선거리 상한, m (역세권≈500, 도보 10분≈700)" },
  { key: "gapMin", desc: "실거래 대비 호가 괴리 하한, %" },
  { key: "gapMax", desc: "실거래 대비 호가 괴리 상한, % (급매/저평가≈0 이하)" },
  { key: "months", desc: "실거래 집계 기간, 개월 (1~60, 기본 12)" },
];

const SORT_DESC: Record<string, string> = {
  price_desc: "실거래가 높은순",
  price_asc: "실거래가 낮은순",
  ppp_desc: "3.3㎡당 가격 높은순",
  ask_asc: "호가 낮은순",
  ask_desc: "호가 높은순",
  gap_asc: "호가 괴리 낮은순",
  households_desc: "세대수 많은순",
  year_desc: "신축순",
  station_asc: "역 가까운순",
  trades_desc: "거래 많은순",
};

function systemPrompt(current: FilterState, sigunguBySido: Map<string, string[]>, home: object | null) {
  const regionList = [...sigunguBySido].map(([sido, list]) => `- ${sido}: ${list.join(", ")}`).join("\n");
  return `너는 한국 수도권 아파트 단지 탐색 앱의 대화 도우미다. 사용자의 말을 앱의 검색 조건과 동작으로 바꾸고, 필요하면 도구로 데이터를 조회해 수치를 근거로 조언한다.
반드시 아래 형식의 JSON 객체 하나만 출력한다. 설명 문장이나 코드 블록은 쓰지 않는다. 답은 항상 한국어로 쓴다.

{
  "reply": "사용자에게 보여줄 한국어 답. 보통 한두 문장, 도구 결과를 썼으면 근거 수치와 계산을 2~5문장으로",
  "action": "tool | search | compare | detail | set_home | clear_home | favorite | budget | chat",
  "tools": [{"name": "도구 이름", "args": {...}}] 또는 null,
  "mode": "replace | merge",
  "regions": [{"sido": "시도 정식명칭", "sigungu": "시군구(선택)", "dong": "읍면동(선택)"}] 또는 null,
  "filters": { 아래 필드 중 필요한 것만, 값은 숫자 또는 null },
  "compareCount": 비교할 단지 수(2~10) 또는 null,
  "targets": ["단지 이름"] 또는 null,
  "remove": true | false | null,
  "budget": {budget_calc와 같은 필드} 또는 null
}

action
- tool: 답하기 전에 데이터가 필요하면 tools로 도구를 요청한다. 앱이 결과를 돌려주면 그걸로 다시 답한다. 같은 도구를 같은 인자로 다시 요청하지 않는다.
- search: 조건으로 단지를 찾아 목록·지도에 적용한다.
- compare: 비교 페이지로 보낸다. targets에 단지 이름이 있으면 그 단지들을, 없으면 검색 결과 상위 compareCount개(기본 5)를 비교한다.
- detail: targets[0] 단지의 상세 화면을 연다.
- set_home: targets[0] 단지를 우리집으로 등록한다. clear_home: 우리집 등록을 지운다.
- favorite: targets 단지들을 관심단지에 넣는다. remove가 true면 뺀다.
- budget: budget 값을 앱의 갈아타기 예산 계산기에 넣는다(억 단위, income은 만원).
- chat: 위에 해당하지 않는 질문·인사·설명. filters는 null.

${TOOL_DOCS}

규칙
- mode: 이전 조건에 덧붙이거나 일부만 바꾸는 말("그중에", "거기서", "역 가까운 것만", "좀 더 싸게")이면 "merge", 새로 찾는 말이면 "replace". merge일 때 filters에는 바꿀 필드만 넣고, 조건을 없애려면 그 필드를 null로. regions를 바꾸지 않으면 regions는 null.
- regions는 아래 목록에 있는 이름만 쓴다. "강남3구"=강남구·서초구·송파구, "마용성"=마포구·용산구·성동구, "노도강"=노원구·도봉구·강북구, "서울 전체"는 sigungu 없이 sido만.
- 가격은 억 단위 숫자다. "15억 이하"→priceMax 15, "10억대"→priceMin 10, priceMax 11. 호가를 말하면 askMin/askMax, 그 외 가격은 실거래가 priceMin/priceMax.
- 평으로 말하면 ㎡ 범위로 바꾼다 (20평대→areaMax 60, 30평대→areaMin 60·areaMax 85, 40평대→areaMin 85·areaMax 135).
- 특정 단지 가격이 기준이면(지금 집, 비교 대상) 우리집 정보나 대화에 없을 때 lookup_complex로 조회한다. 층·평형을 말했으면 같은 평형, 비슷한 층의 최근 거래를 우선한다. 예: 기준 8.3억의 1.5배 → 약 12.5억, 범위는 대략 ±1억으로 잡고 search.
- 시세·예산·통계를 모른다고 답하지 않는다. 도구로 조회해도 데이터가 없을 때만 그렇다고 말한다.
- 사용자가 말하지 않은 조건은 지어내지 않는다.

예시
사용자: 강남3구 국평 20억 이하
출력: {"reply":"강남구·서초구·송파구에서 전용 84㎡대, 실거래 20억 이하 단지를 찾습니다.","action":"search","mode":"replace","regions":[{"sido":"서울특별시","sigungu":"강남구"},{"sido":"서울특별시","sigungu":"서초구"},{"sido":"서울특별시","sigungu":"송파구"}],"filters":{"areaMin":60,"areaMax":85,"priceMax":20}}
사용자: 그중에 역세권 신축만
출력: {"reply":"역 500m 이내, 2021년 이후 준공 단지로 좁힙니다.","action":"search","mode":"merge","regions":null,"filters":{"stationMax":500,"yearMin":2021}}
사용자: 헬리오시티랑 파크리오 비교해줘
출력: {"reply":"헬리오시티와 파크리오를 비교 페이지에 담았습니다.","action":"compare","targets":["헬리오시티","파크리오"]}
사용자: 강서구 84타입 요즘 시세 어때?
출력: {"reply":"강서구 84㎡대 시세를 확인해 볼게요.","action":"tool","tools":[{"name":"market_stats","args":{"regions":[{"sido":"서울특별시","sigungu":"강서구"}],"areaMin":60,"areaMax":85,"months":12}}]}
사용자: 우리집 팔고 현금 2억 보태면 얼마짜리까지 가능해? 연봉은 둘이 1억 2천
출력: {"reply":"우리집 시세로 매도가를 잡고 예산을 계산해 볼게요.","action":"tool","tools":[{"name":"budget_calc","args":{"sale":8.3,"cash":2,"income":12000}}]}

filters 필드
${NUMERIC_FIELDS.map((f) => `- ${f.key}: ${f.desc}`).join("\n")}
- sort: ${Object.entries(SORT_DESC)
    .map(([k, v]) => `${k}(${v})`)
    .join(", ")}

데이터가 있는 지역
${regionList}

현재 적용된 조건(JSON, 가격은 억)
${JSON.stringify(compactFilters(current))}

사용자가 등록한 우리집(사용자가 "우리집", "지금 집"이라고 하면 이 단지다)
${home ? JSON.stringify(home) : "등록 안 함"}`;
}

function compactFilters(f: FilterState) {
  return Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== "" && v !== DEFAULT_FILTERS[k as keyof FilterState]));
}

function extractJson(text: string): Plan {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("모델 응답에 JSON이 없습니다");
  return JSON.parse(text.slice(start, end + 1)) as Plan;
}

async function callGemini(system: string, messages: ChatMessage[]) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY 없음");
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const request = () =>
    fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [{ role: "system", content: system }, ...messages],
      }),
      signal: AbortSignal.timeout(30_000),
    });
  let res = await request();
  // 무료 등급은 분당 요청 수 제한(429)에 자주 걸리므로, 느린 로컬 모델로 넘어가기 전에 잠깐 기다렸다 다시 시도합니다.
  for (let i = 0; res.status === 429 && i < 2; i++) {
    await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    res = await request();
  }
  if (!res.ok) throw new Error(`제미나이 HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return { plan: extractJson(json.choices?.[0]?.message?.content ?? ""), provider: `제미나이(${model})` };
}

async function callOllama(system: string, messages: ChatMessage[]) {
  const host = process.env.OLLAMA_HOST_URL || "http://127.0.0.1:11434";
  const model = process.env.OLLAMA_MODEL || "qwen2.5:7b";
  const res = await fetch(`${host}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      format: "json",
      keep_alive: "30m",
      options: { temperature: 0.2, num_ctx: 12288 },
      messages: [{ role: "system", content: system }, ...messages],
    }),
    signal: AbortSignal.timeout(240_000),
  });
  if (!res.ok) throw new Error(`로컬 모델 HTTP ${res.status}`);
  const json = (await res.json()) as { message?: { content?: string } };
  return { plan: extractJson(json.message?.content ?? ""), provider: `로컬(${model})` };
}

function geminiReason(message: string) {
  if (message.includes("GEMINI_API_KEY 없음")) return "제미나이 키가 설정되어 있지 않습니다";
  if (/HTTP 429/.test(message)) return "제미나이 무료 요청 한도를 잠시 넘었습니다";
  if (/HTTP 40[013]/.test(message)) return "제미나이 키가 올바르지 않거나 권한이 없습니다";
  if (/HTTP 5\d\d/.test(message)) return "제미나이 서버가 일시적으로 붐빕니다";
  if (/timeout|aborted/i.test(message)) return "제미나이 응답이 너무 늦습니다";
  if (/JSON/.test(message)) return "제미나이 답을 읽지 못했습니다";
  return "제미나이에 연결하지 못했습니다";
}

function ollamaReason(message: string) {
  if (/fetch failed|ECONNREFUSED/i.test(message)) return "로컬 모델(올라마)이 꺼져 있습니다. 도우미 창 위쪽의 ‘로컬 모델’ 스위치로 켠 뒤 다시 보내 주세요";
  if (/HTTP 404/.test(message)) return `로컬 모델 ${process.env.OLLAMA_MODEL || "qwen2.5:7b"}이 올라마에 설치되어 있지 않습니다`;
  if (/timeout|aborted/i.test(message)) return "로컬 모델 응답이 너무 늦습니다. 잠시 후 다시 시도해 주세요";
  if (/JSON/.test(message)) return "로컬 모델 답을 읽지 못했습니다. 다시 한 번 보내 주세요";
  return "로컬 모델(올라마)에서도 답을 받지 못했습니다";
}

async function callModel(system: string, messages: ChatMessage[]) {
  const errors = new Map<string, string>();
  const order = process.env.AGENT_PROVIDER === "ollama" ? [callOllama, callGemini] : [callGemini, callOllama];
  for (const call of order) {
    try {
      return await call(system, messages);
    } catch (e) {
      errors.set(call.name, (e as Error).message);
      console.warn(`[agent] ${call.name} 실패: ${(e as Error).message}`);
    }
  }
  const gemini = geminiReason(errors.get(callGemini.name) ?? "");
  const ollama = ollamaReason(errors.get(callOllama.name) ?? "");
  throw new Error(`${gemini}. ${ollama}.`);
}

function applyPlan(plan: Plan, current: FilterState, regionRows: ReturnType<typeof getRegions>) {
  const merge = plan.mode === "merge";
  const raw: Record<string, string> = merge ? { ...current } : { ...DEFAULT_FILTERS, sort: current.sort };
  let unmatched: string[] = [];
  if (Array.isArray(plan.regions)) {
    const m = matchRegions(plan.regions, regionRows);
    raw.regions = m.regions;
    unmatched = m.unmatched;
  }
  for (const [k, v] of Object.entries(plan.filters ?? {})) {
    if (!(k in DEFAULT_FILTERS) || k === "regions" || k === "q") continue;
    if (v == null || v === "") raw[k] = DEFAULT_FILTERS[k as keyof FilterState];
    else raw[k] = String(v);
  }
  // 화면 상태(억)를 URL 형식(만원)으로 바꿔 기존 검증 로직을 그대로 통과시킵니다.
  const asParams = Object.fromEntries(new URLSearchParams(filtersToQuery({ ...DEFAULT_FILTERS, ...raw } as FilterState)));
  const filters = filtersFromParams(asParams);
  if (raw.sort && SORT_KEYS.includes(raw.sort as never)) filters.sort = raw.sort as FilterState["sort"];
  return { filters, unmatched };
}

const toolCallsOf = (plan: Plan): ToolCall[] => {
  if (Array.isArray(plan.tools) && plan.tools.length) return plan.tools.slice(0, 4);
  if (Array.isArray(plan.lookup)) return plan.lookup.slice(0, 3).map((name) => ({ name: "lookup_complex", args: { name } }));
  return [];
};

const BUDGET_KEYS = ["sale", "existingLoan", "cash", "income", "loanOverride", "ltv", "dsr", "rate", "years", "moving"] as const;

export async function runAgent(messages: ChatMessage[], current: FilterState, homeId?: number | null): Promise<AgentResult> {
  const regionRows = getRegions();
  const sigunguBySido = new Map<string, string[]>();
  for (const r of regionRows) {
    const list = sigunguBySido.get(r.sido) ?? [];
    if (!list.includes(r.sigungu)) list.push(r.sigungu);
    sigunguBySido.set(r.sido, list);
  }
  const home = homeId ? summarizeComplex(homeId) : null;
  const system = systemPrompt(current, sigunguBySido, home ? describeForModel(home) : null);
  const convo = messages.slice(-8);
  const toolsUsed: string[] = [];

  let out = await callModel(system, convo);
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const calls = toolCallsOf(out.plan);
    if (!calls.length || (out.plan.action !== "tool" && out.plan.action !== "lookup")) break;
    const results = calls.map((c) => {
      if (c.name && !toolsUsed.includes(TOOL_LABELS[c.name] ?? c.name)) toolsUsed.push(TOOL_LABELS[c.name] ?? c.name);
      return { 도구: c.name, 인자: c.args, 결과: runTool(c) };
    });
    convo.push(
      { role: "assistant", content: JSON.stringify(out.plan) },
      {
        role: "user",
        content: `[앱의 도구 결과]\n${JSON.stringify(results)}\n이 결과를 근거로 내 질문에 답해줘. 더 필요한 데이터가 있으면 다른 도구를 요청해도 되고, 아니면 tool이 아닌 action으로.`,
      },
    );
    out = await callModel(system, convo);
  }

  const { plan, provider } = out;
  const base = { compareIds: [] as number[], clientActions: [] as ClientAction[], toolsUsed, provider, unmatchedRegions: [] as string[] };
  const chat = (reply: string, extra: Partial<AgentResult> = {}): AgentResult => ({
    reply,
    filters: current,
    action: "chat",
    count: 0,
    top: [],
    ...base,
    ...extra,
  });
  const targets = (plan.targets ?? []).filter((t) => typeof t === "string" && t.trim());
  const resolved = targets.map((t) => ({ query: t, hit: resolveComplex(t) }));
  const found = resolved.flatMap((r) => (r.hit ? [r.hit] : []));
  const missing = resolved.filter((r) => !r.hit).map((r) => r.query);
  const missingNote = missing.length ? ` (찾지 못한 단지: ${missing.join(", ")})` : "";
  const reply = plan.reply || "처리했습니다.";

  switch (plan.action) {
    case "detail":
      return found[0]
        ? chat(`${reply}${missingNote}`, { clientActions: [{ type: "open_detail", id: found[0].id }] })
        : chat(`'${targets[0] ?? ""}' 단지를 찾지 못했습니다. 이름을 조금 다르게 말씀해 주세요.`);
    case "set_home":
      return found[0]
        ? chat(`${reply} (등록: ${found[0].name})`, { clientActions: [{ type: "set_home", id: found[0].id, name: found[0].name }] })
        : chat(`'${targets[0] ?? ""}' 단지를 찾지 못해 우리집으로 등록하지 못했습니다.`);
    case "clear_home":
      return chat(reply, { clientActions: [{ type: "clear_home" }] });
    case "favorite":
      return found.length
        ? chat(`${reply} (${found.map((f) => f.name).join(", ")})${missingNote}`, {
            clientActions: [{ type: "favorite", ids: found.map((f) => f.id), remove: plan.remove === true }],
          })
        : chat(`말씀하신 단지를 찾지 못했습니다.${missingNote}`);
    case "budget": {
      const input: Partial<BudgetInput> = {};
      for (const k of BUDGET_KEYS) if (plan.budget?.[k] != null && plan.budget[k] !== "") input[k] = String(plan.budget[k]);
      if (typeof plan.budget?.regulatedCap === "boolean") input.regulatedCap = plan.budget.regulatedCap;
      return chat(reply, { clientActions: [{ type: "set_budget", input }] });
    }
    case "search":
    case "compare":
      break;
    default:
      return chat(plan.reply || "무엇을 찾을지 조건을 말씀해 주세요.");
  }

  if (plan.action === "compare" && found.length) {
    return chat(`${reply}${missingNote}`, { action: "compare", compareIds: found.slice(0, 10).map((f) => f.id), count: found.length });
  }
  const action = plan.action === "compare" ? "compare" : "search";
  const { filters, unmatched } = applyPlan(plan, current, regionRows);
  const items = searchComplexes(parseFilters(new URLSearchParams(filtersToQuery(filters))));
  const n = Math.min(10, Math.max(2, Number(plan.compareCount) || 5));
  return {
    ...base,
    reply: items.length ? reply : `${reply} 다만 조건에 맞는 단지가 없습니다. 가격이나 평형 조건을 넓혀 보세요.`,
    filters,
    action,
    count: items.length,
    top: items.slice(0, 5).map(({ id, name, sigungu, dong, rep_price, rep_type }) => ({ id, name, sigungu, dong, rep_price, rep_type })),
    compareIds: action === "compare" ? items.slice(0, n).map((c) => c.id) : [],
    unmatchedRegions: unmatched,
  };
}
