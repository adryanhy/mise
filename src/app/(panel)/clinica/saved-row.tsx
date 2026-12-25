"use client";

import { useEffect, useState, type ReactNode } from "react";

const HIGHLIGHT_MS = 2000;

/** The address of a list that marks the row `key` as just saved. */
export const savedHref = (path: string, key: string) => `${path}?salvo=${key}`;

/** A row of a list. The one that was just saved stands out for a moment. */
export function SavedRow({
  isSaved,
  children,
}: {
  isSaved: boolean;
  children: ReactNode;
}) {
  const [isMarked, setIsMarked] = useState(isSaved);

  useEffect(() => {
    if (!isMarked) return;
    const timer = setTimeout(() => {
      setIsMarked(false);
      // So that a reload does not mark it again.
      window.history.replaceState(null, "", window.location.pathname);
    }, HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [isMarked]);

  return <li className={isMarked ? "bg-brand-soft" : undefined}>{children}</li>;
}
