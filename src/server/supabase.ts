import "server-only";
import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { getEnv } from "@/lib/env";

/**
 * Sign-in, refresh and sign-out all run on the server, so browser code never
 * needs the tokens and the session cookies can be HttpOnly.
 */
export function sessionCookieOptions() {
  return {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV !== "development",
  } as const;
}

/** The default name of the library. A long session adds ".0", ".1"... to it. */
export function sessionCookieName() {
  const [project] = new URL(getEnv().SUPABASE_URL).hostname.split(".");
  return `sb-${project}-auth-token`;
}

/** Create one per request: the client holds the session of one user. */
export function createAuthClient(cookies: CookieMethodsServer) {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = getEnv();
  return createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies,
    cookieOptions: { ...sessionCookieOptions(), name: sessionCookieName() },
  });
}

/** True for a refusal, and false when the Auth server is busy or out of reach. */
export function isRefusal({ status = 0 }: { status?: number }) {
  return status >= 400 && status < 500 && status !== 429;
}
