import type { NextRequest } from "next/server";
import { getMeta, parseFilters, searchComplexes } from "@/lib/query";

export async function GET(request: NextRequest) {
  const filters = parseFilters(request.nextUrl.searchParams);
  const items = searchComplexes(filters);
  return Response.json({ filters, count: items.length, items, meta: getMeta() });
}
