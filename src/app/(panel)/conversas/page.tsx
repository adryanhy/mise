import type { Metadata } from "next";
import { Suspense } from "react";
import { getCurrentStore } from "@/server/auth";
import { isPresenting } from "@/server/presentation";
import { Refresh } from "../refresh";
import {
  ColumnsLoading,
  ListLoading,
  TalkLoading,
} from "./conversations-loading";
import { ColumnsScreen, ListScreen, TalkScreen } from "./screens";

export const metadata: Metadata = { title: "Conversas | Mise" };

export default async function ConversationsPage({
  searchParams,
}: PageProps<"/conversas">) {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const { conversa, lista } = await searchParams;
  const id = typeof conversa === "string" ? conversa : undefined;
  if (await isPresenting()) {
    return (
      <Suspense fallback={<ColumnsLoading />}>
        <ColumnsScreen
          id={id}
          list={typeof lista === "string" ? lista : undefined}
          segment={store.segment}
        />
      </Suspense>
    );
  }

  const showsAgent = lista === "agente";
  return (
    <>
      {/* The key shows the loading when another conversation opens. */}
      <Suspense
        key={id ?? ""}
        fallback={id ? <TalkLoading /> : <ListLoading />}
      >
        {id ? (
          <TalkScreen id={id} showsAgent={showsAgent} segment={store.segment} />
        ) : (
          <ListScreen showsAgent={showsAgent} segment={store.segment} />
        )}
      </Suspense>
      <Refresh everySeconds={5} />
    </>
  );
}
