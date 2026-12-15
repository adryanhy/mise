import { useSyncExternalStore } from "react";

// The code of the link lives only in this variable: not in the address, in the
// history or in any storage of the browser.
let code: string | null = null;

function takeFromAddress() {
  const { hash, pathname } = window.location;
  const found = new URLSearchParams(hash.slice(1)).get("token_hash");
  if (!found) return;
  code = found;
  // With its own state, Next.js does not see this change of the address, and
  // could write the old one again. The second call tells it.
  window.history.replaceState(window.history.state, "", pathname);
  setTimeout(() => window.history.replaceState(null, "", pathname));
}

function subscribe(onChange: () => void) {
  takeFromAddress();
  // Another link opened in the same tab does not load the page again.
  const handleChange = () => {
    takeFromAddress();
    onChange();
  };
  window.addEventListener("hashchange", handleChange);
  return () => window.removeEventListener("hashchange", handleChange);
}

/** The code of the link, null without one, or undefined while the page loads. */
export function useLinkCode(): string | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => code,
    () => undefined,
  );
}
