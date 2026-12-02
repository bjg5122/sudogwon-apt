import { connection } from "next/server";
import { getRegions } from "@/lib/query";

export async function GET() {
  await connection();
  return Response.json({ regions: getRegions() });
}
