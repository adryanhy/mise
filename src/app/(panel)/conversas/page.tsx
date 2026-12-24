import type { Metadata } from "next";
import { EmptyState } from "@/components/screen-state";
import { titleClass } from "@/components/styles";
import { getCurrentStore } from "@/server/auth";

export const metadata: Metadata = { title: "Conversas | Mise" };

export default async function ConversationsPage() {
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;

  return (
    <>
      <h1 className={titleClass}>Conversas</h1>
      <EmptyState icon="chat" title="Em construção" />
    </>
  );
}
