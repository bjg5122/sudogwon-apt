import { Suspense } from "react";
import AptExplorer, { type View } from "@/components/AptExplorer";
import { filtersFromParams } from "@/components/types";

const VIEWS: View[] = ["split", "list", "map"];

async function Explorer({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const sp = await searchParams;
  const view = VIEWS.find((v) => v === sp.view) ?? "split";
  const complex = Number(sp.complex);
  return (
    <AptExplorer
      initialFilters={filtersFromParams(sp)}
      initialView={view}
      initialComplexId={Number.isInteger(complex) && complex > 0 ? complex : null}
    />
  );
}

export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<div className="flex h-screen items-center justify-center text-gray-500">불러오는 중…</div>}>
      <Explorer searchParams={searchParams} />
    </Suspense>
  );
}
