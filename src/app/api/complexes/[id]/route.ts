import type { NextRequest } from "next/server";
import { getComplexDetail } from "@/lib/query";

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/complexes/[id]">) {
  const { id } = await ctx.params;
  const detail = getComplexDetail(Number(id));
  if (!detail) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(detail);
}
