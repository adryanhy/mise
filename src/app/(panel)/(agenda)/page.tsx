import type { Metadata } from "next";
import { Suspense } from "react";
import { businessNow } from "@/lib/business-date";
import { dateSchema } from "@/lib/validation/panel";
import { getCurrentStore } from "@/server/auth";
import { Agenda } from "./agenda";
import { AgendaLoading } from "./agenda-loading";
import { RefreshEachMinute } from "./refresh-each-minute";

export const metadata: Metadata = { title: "Agenda | Mise" };

export default async function AgendaPage({ searchParams }: PageProps<"/">) {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  // A wrong date in the address shows today.
  const date = dateSchema.safeParse((await searchParams).data).data;
  return (
    <>
      {/* The key shows the loading again when the day changes. */}
      <Suspense
        key={date}
        fallback={<AgendaLoading date={date ?? businessNow(new Date()).date} />}
      >
        <Agenda date={date} segment={store.segment} />
      </Suspense>
      <RefreshEachMinute />
    </>
  );
}
