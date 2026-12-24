import { Loading, Skeleton } from "@/components/skeleton";
import { AgendaHeader } from "./agenda-header";

/** With the real heights, so that nothing jumps when the agenda arrives. */
export function AgendaLoading({ date }: { date: string }) {
  return (
    <>
      <AgendaHeader date={date} bookHref="/agendar" />
      <Loading label="Carregando a agenda">
        <Skeleton className="mt-3 h-12" />
        <Skeleton className="mt-3 h-59 rounded-block" />
        <div className="mt-3 flex gap-3.5 px-1.5 pb-3">
          <Skeleton className="h-5.5 w-24" />
          <Skeleton className="h-5.5 w-22" />
          <Skeleton className="h-5.5 w-15" />
        </div>
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="flex items-center gap-3 border-t border-line px-1.5 py-3"
          >
            <Skeleton className="h-5.5 w-13" />
            <div className="flex-1">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="mt-2 h-3 w-4/5" />
            </div>
            <Skeleton className="h-7.5 w-21 rounded-full" />
          </div>
        ))}
      </Loading>
    </>
  );
}
