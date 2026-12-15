import "server-only";
import type { JWK } from "@supabase/supabase-js";
import { z } from "zod";
import { getEnv } from "@/lib/env";

const FRESH_MS = 10 * 60_000;
const RETRY_MS = 60_000;
const USABLE_MS = 60 * 60_000;
const TIMEOUT_MS = 3_000;

const listSchema = z.object({ keys: z.array(z.unknown()) });
// The only algorithm in use. docs/deploy.md explains how to change the key.
const keySchema = z.looseObject({
  kty: z.literal("EC"),
  crv: z.literal("P-256"),
  alg: z.literal("ES256"),
  kid: z.string().min(1),
  key_ops: z.array(z.string()).default(["verify"]),
});

let current: { keys: JWK[]; loadedAt: number } | null = null;
let retryAt = 0;
let loading: Promise<void> | null = null;

async function load(url: URL) {
  const startedAt = Date.now();
  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const keys = listSchema.parse(await response.json()).keys.flatMap((key) => {
      const result = keySchema.safeParse(key);
      return result.success ? [result.data] : [];
    });
    if (keys.length === 0) throw new Error("no ES256 key");
    current = { keys, loadedAt: startedAt };
  } catch (error) {
    retryAt = Date.now() + RETRY_MS;
    const reason = error instanceof Error ? error.name : "unknown";
    console.error(`Public keys could not be loaded (${reason})`);
  }
}

/**
 * The public keys that sign the sessions, or null when there is no list. Only
 * the age of the list causes a request, never something that a visitor sent.
 */
export async function getAuthKeys(): Promise<JWK[] | null> {
  const age = () => (current ? Date.now() - current.loadedAt : Infinity);

  if (age() >= FRESH_MS && Date.now() >= retryAt) {
    const url = new URL(
      "/auth/v1/.well-known/jwks.json",
      getEnv().SUPABASE_URL,
    );
    loading ??= load(url).finally(() => (loading = null));
    await loading;
  }
  return age() < USABLE_MS ? (current?.keys ?? null) : null;
}
