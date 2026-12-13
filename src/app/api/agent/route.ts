import { DEFAULT_FILTERS, type FilterState } from "@/components/types";
import { runAgent, type ChatMessage } from "@/lib/agent";

export async function POST(request: Request) {
  let body: { messages?: ChatMessage[]; filters?: Partial<FilterState>; homeId?: number | null };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }
  const messages = (body.messages ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return Response.json({ error: "질문을 입력하세요." }, { status: 400 });
  }
  try {
    const homeId = Number.isInteger(body.homeId) && Number(body.homeId) > 0 ? Number(body.homeId) : null;
    const result = await runAgent(messages, { ...DEFAULT_FILTERS, ...body.filters }, homeId);
    return Response.json(result);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
