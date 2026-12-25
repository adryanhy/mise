"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const MINUTE = 60_000;

/** Keeps "em 18 min" and the statuses right on a screen that stays open. */
export function RefreshEachMinute() {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      // Without a connection, Next.js would leave the page.
      if (document.visibilityState === "visible" && navigator.onLine) {
        router.refresh();
      }
    };
    const timer = setInterval(refresh, MINUTE);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  return null;
}
