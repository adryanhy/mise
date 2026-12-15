"use client";

import { useSyncExternalStore } from "react";

// Shared by the forms of who is not signed in.

const focusClass =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

export const inputClass = `mt-1 block w-full rounded-lg border border-neutral-500 bg-white px-3 py-3 text-base ${focusClass}`;
export const buttonClass = `block w-full rounded-lg bg-neutral-900 px-4 py-3 text-center text-base font-medium text-white ${focusClass} disabled:opacity-60`;
export const linkClass = `block py-2 text-center text-sm font-medium underline ${focusClass}`;

const noSubscription = () => () => {};

/** False in the HTML from the server: without JavaScript no form can work. */
export function useIsReady() {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}
