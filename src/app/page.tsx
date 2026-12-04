import { Suspense } from "react";
import AptExplorer from "@/components/AptExplorer";
import { filtersFromParams } from "@/components/types";

async function Explorer({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const sp = await searchParams;
  return <AptExplorer initialFilters={filtersFromParams(sp)} />;
}

export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<div className="flex h-screen items-center justify-center text-gray-400">불러오는 중…</div>}>
      <Explorer searchParams={searchParams} />
    </Suspense>
  );
}
