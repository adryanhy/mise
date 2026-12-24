"use client";

import { useSyncExternalStore } from "react";

const noSubscription = () => () => {};

/** False in the HTML from the server: without JavaScript no form can work. */
export function useIsReady() {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}
