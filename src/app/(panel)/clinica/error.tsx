"use client";

import { ErrorState } from "@/components/screen-state";

export default function ClinicError({ retry }: { retry: () => void }) {
  return <ErrorState what="a clínica" onRetry={retry} />;
}
