import type { Metadata } from "next";
import ComparePage from "@/components/ComparePage";

export const metadata: Metadata = { title: "단지 비교 · 수도권 아파트 단지 탐색" };

export default function Page() {
  return <ComparePage />;
}
