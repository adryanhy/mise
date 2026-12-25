"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reads a screen that stays open again, without losing what is typed in it. */
export function Refresh({ everySeconds }: { everySeconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      // Without a connection, Next.js would leave the page.
      if (document.visibilityState === "visible" && navigator.onLine) {
        router.refresh();
      }
    };
    const timer = setInterval(refresh, everySeconds * 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, everySeconds]);
  return null;
}
