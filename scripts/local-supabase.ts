import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

const root = fileURLToPath(new URL("..", import.meta.url));
const cli = fileURLToPath(
  new URL("../node_modules/supabase/dist/supabase.js", import.meta.url),
);

const statusSchema = z.object({
  API_URL: z.url({
    protocol: /^http$/,
    hostname: /^(127\.0\.0\.1|localhost)$/,
  }),
  SECRET_KEY: z.string().min(1),
});

function parseJson(output: string): unknown {
  try {
    return JSON.parse(output);
  } catch {
    // The original error could show a part of the output, which has the key.
    throw new Error("Unexpected output from: supabase status");
  }
}

/**
 * Administrative client of the local Auth server. The key comes straight from
 * the Supabase CLI, so it is never in .env, where the app could read it.
 */
export function createLocalAuthAdmin() {
  let output: string;
  try {
    output = execFileSync(process.execPath, [cli, "status", "-o", "json"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1" },
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    throw new Error("Local Supabase is not running. Use: npm run auth:start");
  }

  const { API_URL, SECRET_KEY } = statusSchema.parse(parseJson(output));
  return createClient(API_URL, SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
