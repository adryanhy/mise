"use client";

import { ErrorState } from "@/components/screen-state";

export default function ConversationsError({ retry }: { retry: () => void }) {
  return <ErrorState what="as conversas" onRetry={retry} />;
}
