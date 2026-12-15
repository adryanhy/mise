import "server-only";
import { combineChunks, stringFromBase64URL } from "@supabase/ssr";
import { createClient, type JWK } from "@supabase/supabase-js";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { getAuthKeys } from "./auth-keys";
import { sessionCookieName } from "./supabase";

type Cookie = { name: string; value: string };

export type SessionCheck =
  /** There is no session cookie. */
  | { status: "absent" }
  /** The cookie did not come from a session of this application. */
  | { status: "refused" }
  /** There are no public keys to check the cookie with. */
  | { status: "unchecked" }
  | { status: "accepted"; keys: JWK[] };

const BASE64_PREFIX = "base64-";
const sessionSchema = z.object({ access_token: z.string() });
const headerSchema = z.object({ alg: z.literal("ES256"), kid: z.string() });

/** Wider than the name in use, so that no leftover part stays behind. */
export function isSessionCookie({ name }: { name: string }) {
  return name.startsWith("sb-") && name.includes("auth-token");
}

/** Reads the same value that the library reads. It throws on broken text. */
async function readAccessToken(cookies: Cookie[]): Promise<string> {
  const text = await combineChunks(
    sessionCookieName(),
    (name) => cookies.find((cookie) => cookie.name === name)?.value,
  );
  const json = text?.startsWith(BASE64_PREFIX)
    ? stringFromBase64URL(text.slice(BASE64_PREFIX.length))
    : (text ?? "");
  return sessionSchema.parse(JSON.parse(json)).access_token;
}

async function isSignedByUs(cookies: Cookie[], keys: JWK[]): Promise<boolean> {
  try {
    const token = await readAccessToken(cookies);
    const header = headerSchema.parse(
      JSON.parse(stringFromBase64URL(token.split(".")[0] ?? "")),
    );
    // With any other header, getClaims would ask the Auth server.
    if (!keys.some(({ kid }) => kid === header.kid)) return false;

    const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = getEnv();
    const { auth } = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data } = await auth.getClaims(token, {
      allowExpired: true,
      jwks: { keys },
    });
    return data !== null;
  } catch {
    return false;
  }
}

/**
 * Checks the cookie without a request about it, so that only real sessions reach
 * the Auth server. An expired session is accepted, because it can still be renewed.
 */
export async function checkSessionCookie(
  cookies: Cookie[],
): Promise<SessionCheck> {
  if (!cookies.some(isSessionCookie)) return { status: "absent" };

  const keys = await getAuthKeys();
  if (!keys) return { status: "unchecked" };
  if (!(await isSignedByUs(cookies, keys))) return { status: "refused" };
  return { status: "accepted", keys };
}
