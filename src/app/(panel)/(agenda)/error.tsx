"use client";

import { ErrorState } from "@/components/screen-state";

export default function AgendaError({ retry }: { retry: () => void }) {
  return <ErrorState what="a agenda" onRetry={retry} />;
}
