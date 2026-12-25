import { Loading, Skeleton } from "@/components/skeleton";
import { titleClass } from "@/components/styles";
import { Columns } from "./columns";
import { talkClass } from "./talk-class";

/** With the real heights, so that nothing jumps when the list arrives. */
export function ListLoading() {
  return (
    <>
      <div className="flex min-h-12 items-end px-1">
        <h1
          className={`-mr-3 ${titleClass} text-[length:min(var(--text-title),15vw)]!`}
        >
          Conversas
        </h1>
      </div>
      <Loading label="Carregando as conversas">
        <div className="mt-3 flex gap-1.5">
          <Skeleton className="h-11 w-30 rounded-full" />
          <Skeleton className="h-11 w-36 rounded-full" />
        </div>
        <div className="mt-3">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="flex gap-3 px-1 py-3">
              <Skeleton className="size-11 rounded-full" />
              <div className="flex-1">
                <Skeleton className="h-4 w-2/5" />
                <Skeleton className="mt-2 h-3.5 w-full" />
                <Skeleton className="mt-2 h-7.5 w-32 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      </Loading>
    </>
  );
}

export function TalkLoading() {
  return (
    <div className={talkClass}>
      <Loading label="Carregando a conversa">
        <div className="flex items-center gap-2.5 border-b border-line py-2 pr-3.5 pl-12">
          <Skeleton className="size-11 rounded-full" />
          <div className="flex-1">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="mt-2 h-3 w-3/5" />
          </div>
        </div>
        <div className="grid gap-2 p-3.5">
          <Skeleton className="h-15 rounded-item" />
          <Skeleton className="mt-4 h-13 w-3/5 rounded-item" />
          <Skeleton className="h-18 w-4/5 justify-self-end rounded-item" />
          <Skeleton className="h-13 w-3/5 rounded-item" />
        </div>
      </Loading>
    </div>
  );
}

/** The list and the conversation, in the presentation. */
export function ColumnsLoading() {
  return (
    <Columns list={<ListLoading />}>
      <TalkLoading />
    </Columns>
  );
}
