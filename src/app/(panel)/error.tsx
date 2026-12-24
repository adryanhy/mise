"use client";

import { ErrorState } from "@/components/screen-state";

export default function PanelError({ retry }: { retry: () => void }) {
  return <ErrorState what="esta tela" onRetry={retry} />;
}
