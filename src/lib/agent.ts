import { DEFAULT_FILTERS, filtersFromParams, filtersToQuery, SORT_KEYS, type FilterState } from "@/components/types";
import { describeForModel, lookupComplexes, summarizeComplex } from "./complexLookup";
import { getRegions, parseFilters, searchComplexes, type ComplexRow } from "./query";
import { serializeRegions, type RegionToken } from "./regions";

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type AgentResult = {
  reply: string;
  filters: FilterState;
  action: "search" | "compare" | "chat";
  count: number;
  top: Pick<ComplexRow, "id" | "name" | "sigungu" | "dong" | "rep_price" | "rep_type">[];
  compareIds: number[];
  provider: string;
  unmatchedRegions: string[];
};

type Plan = {
  reply?: string;
  action?: string;
  mode?: string;
  regions?: { sido?: string; sigungu?: string; dong?: string }[] | null;
  filters?: Record<string, unknown> | null;
  compareCount?: number | null;
  lookup?: string[] | null;
};

const MAX_LOOKUP_ROUNDS = 2;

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
  return `너는 한국 수도권 아파트 단지 탐색 앱의 대화 도우미다. 사용자가 한국어로 말한 조건을 앱의 검색 조건으로 바꾸고, 필요하면 단지 시세를 근거로 조언한다.
반드시 아래 형식의 JSON 객체 하나만 출력한다. 설명 문장이나 코드 블록은 쓰지 않는다.

{
  "reply": "사용자에게 보여줄 한국어 답. 보통 한두 문장, 시세를 근거로 계산했으면 기준 가격과 계산을 2~4문장으로 설명",
  "action": "search | compare | chat | lookup",
  "lookup": ["시세를 조회할 단지 이름"] 또는 null,
  "mode": "replace | merge",
  "regions": [{"sido": "시도 정식명칭", "sigungu": "시군구(선택)", "dong": "읍면동(선택)"}] 또는 null,
  "filters": { 아래 필드 중 필요한 것만, 값은 숫자 또는 null },
  "compareCount": 비교할 단지 수(2~10) 또는 null
}

규칙
- action: 조건으로 단지를 찾으면 "search". 사용자가 비교하자고 하면 "compare"(검색 결과 상위 compareCount개를 비교 페이지로 보냄, 기본 5). 조건과 무관한 질문·인사는 "chat"이고 filters는 null.
- mode: 이전 조건에 덧붙이거나 일부만 바꾸는 말("그중에", "거기서", "역 가까운 것만", "좀 더 싸게")이면 "merge". 새로 찾는 말이면 "replace".
- merge일 때 filters에는 바꿀 필드만 넣고, 조건을 없애려면 그 필드를 null로 넣는다. regions를 바꾸지 않으면 regions는 null.
- regions는 아래 목록에 있는 이름만 쓴다. "강남3구"=강남구·서초구·송파구, "마용성"=마포구·용산구·성동구, "노도강"=노원구·도봉구·강북구, "서울 전체"는 sigungu 없이 sido만.
- 가격은 억 단위 숫자다. "15억 이하"→priceMax 15, "10억대"→priceMin 10, priceMax 11. 호가를 말하면 askMin/askMax, 그 외 가격은 실거래가 priceMin/priceMax.
- 사용자가 특정 단지(지금 사는 집, 비교 대상 등)의 가격을 기준으로 말하면, 그 단지 시세가 아래 "우리집"이나 대화에 이미 주어지지 않은 경우 action "lookup"으로 단지 이름을 요청한다. 그러면 앱이 실거래 요약을 돌려준다.
- 조회 결과를 받으면 그 수치로 계산해 답한다. 층·평형을 말했으면 같은 평형, 비슷한 층의 최근 거래를 우선한다. 예: 기준 8.3억의 1.5배 → 약 12.5억, 범위는 대략 ±1억(11.5~13.5억)으로 잡고 action "search"로 priceMin/priceMax를 넣는다.
- 시세를 모른다고 답하지 않는다. 조회해도 거래가 없을 때만 그렇다고 말하고 가격을 물어본다.
- 사용자가 말하지 않은 조건은 지어내지 않는다.
- sort는 정렬 기준 키 하나 또는 null.

예시
사용자: 강남3구 국평 20억 이하
출력: {"reply":"강남구·서초구·송파구에서 전용 84㎡대, 실거래 20억 이하 단지를 찾습니다.","action":"search","mode":"replace","regions":[{"sido":"서울특별시","sigungu":"강남구"},{"sido":"서울특별시","sigungu":"서초구"},{"sido":"서울특별시","sigungu":"송파구"}],"filters":{"areaMin":60,"areaMax":85,"priceMax":20},"compareCount":null}
사용자: 그중에 역세권 신축만
출력: {"reply":"역 500m 이내, 2021년 이후 준공 단지로 좁힙니다.","action":"search","mode":"merge","regions":null,"filters":{"stationMax":500,"yearMin":2021},"compareCount":null}
사용자: 마포 용산 10억대 20평대, 상위 3개 비교해줘
출력: {"reply":"마포구·용산구 전용 59㎡대(20평대), 실거래 10억대 단지 중 상위 3개를 비교합니다.","action":"compare","mode":"replace","regions":[{"sido":"서울특별시","sigungu":"마포구"},{"sido":"서울특별시","sigungu":"용산구"}],"filters":{"areaMax":60,"priceMin":10,"priceMax":11},"compareCount":3}
- 평으로 말하면 평 숫자를 그대로 넣지 말고 위 대응대로 ㎡ 범위로 바꾼다 (20평대→areaMax 60, 30평대→areaMin 60·areaMax 85, 40평대→areaMin 85·areaMax 135).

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
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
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
      options: { temperature: 0.2, num_ctx: 8192 },
      messages: [{ role: "system", content: system }, ...messages],
    }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`로컬 모델 HTTP ${res.status}`);
  const json = (await res.json()) as { message?: { content?: string } };
  return { plan: extractJson(json.message?.content ?? ""), provider: `로컬(${model})` };
}

function normalizeName(s: string) {
  return s.replace(/\s+/g, "");
}

/** 모델이 준 지역명을 실제 데이터의 지역 토큰으로 맞춥니다. "강남"→강남구, "서울"→서울특별시 */
function matchRegions(input: NonNullable<Plan["regions"]>, rows: { sido: string; sigungu: string; dong: string }[]) {
  const sidos = [...new Set(rows.map((r) => r.sido))];
  const tokens: RegionToken[] = [];
  const unmatched: string[] = [];
  for (const r of input) {
    const sidoIn = normalizeName(r.sido ?? "");
    const sigunguIn = normalizeName(r.sigungu ?? "");
    const dongIn = normalizeName(r.dong ?? "");
    const sido = sidos.find((s) => sidoIn && (s === sidoIn || s.startsWith(sidoIn.slice(0, 2))));
    const pool = rows.filter((x) => !sido || x.sido === sido);
    if (dongIn) {
      const hit = pool.find((x) => normalizeName(x.dong) === dongIn && (!sigunguIn || normalizeName(x.sigungu).startsWith(sigunguIn.replace(/구$/, ""))));
      if (hit) {
        tokens.push({ sido: hit.sido, sigungu: hit.sigungu, dong: hit.dong });
        continue;
      }
    }
    if (sigunguIn) {
      const exact = pool.find((x) => normalizeName(x.sigungu) === sigunguIn);
      const loose = exact ?? pool.find((x) => normalizeName(x.sigungu).startsWith(sigunguIn.replace(/(시|군|구)$/, "")));
      if (loose) tokens.push({ sido: loose.sido, sigungu: loose.sigungu });
      else unmatched.push([r.sido, r.sigungu, r.dong].filter(Boolean).join(" "));
      continue;
    }
    if (sido) tokens.push({ sido });
    else unmatched.push([r.sido, r.sigungu, r.dong].filter(Boolean).join(" "));
  }
  return { regions: serializeRegions(tokens), unmatched };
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

async function callModel(system: string, messages: ChatMessage[]) {
  const errors: string[] = [];
  const order = process.env.AGENT_PROVIDER === "ollama" ? [callOllama, callGemini] : [callGemini, callOllama];
  for (const call of order) {
    try {
      return await call(system, messages);
    } catch (e) {
      errors.push((e as Error).message);
      console.warn(`[agent] ${call.name} 실패: ${(e as Error).message}`);
    }
  }
  throw new Error(`대화 모델을 호출하지 못했습니다: ${errors.join(" / ")}`);
}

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

  let out = await callModel(system, convo);
  for (let round = 0; round < MAX_LOOKUP_ROUNDS && out.plan.action === "lookup"; round++) {
    const names = (out.plan.lookup ?? []).filter((n) => typeof n === "string" && n.trim()).slice(0, 3);
    const results = names.map((n) => ({ 요청: n, 후보: lookupComplexes(n).map(describeForModel) }));
    convo.push(
      { role: "assistant", content: JSON.stringify(out.plan) },
      {
        role: "user",
        content: `[앱의 단지 조회 결과]\n${JSON.stringify(results)}\n위 수치를 근거로 내 처음 질문에 다시 답해줘. 후보가 여러 개면 가장 알맞은 단지를 골라 reply에 어떤 단지·평형 기준인지 밝혀줘. action은 lookup이 아닌 것으로.`,
      },
    );
    out = await callModel(system, convo);
  }

  const { plan, provider } = out;
  const action = plan.action === "compare" ? "compare" : plan.action === "search" ? "search" : "chat";
  if (action === "chat") {
    return { reply: plan.reply || "무엇을 찾을지 조건을 말씀해 주세요.", filters: current, action, count: 0, top: [], compareIds: [], provider, unmatchedRegions: [] };
  }
  const { filters, unmatched } = applyPlan(plan, current, regionRows);
  const items = searchComplexes(parseFilters(new URLSearchParams(filtersToQuery(filters))));
  const n = Math.min(10, Math.max(2, Number(plan.compareCount) || 5));
  const reply = plan.reply || "조건에 맞는 단지를 찾았습니다.";
  return {
    reply: items.length ? reply : `${reply} 다만 조건에 맞는 단지가 없습니다. 가격이나 평형 조건을 넓혀 보세요.`,
    filters,
    action,
    count: items.length,
    top: items.slice(0, 5).map(({ id, name, sigungu, dong, rep_price, rep_type }) => ({ id, name, sigungu, dong, rep_price, rep_type })),
    compareIds: action === "compare" ? items.slice(0, n).map((c) => c.id) : [],
    provider,
    unmatchedRegions: unmatched,
  };
}
