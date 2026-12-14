import "server-only";
import { z } from "zod";

const LOCAL_HOSTS = ["127.0.0.1", "localhost", "[::1]"];

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Passwords and tokens travel to this address, so only a local one can be HTTP.
  SUPABASE_URL: z.url({ protocol: /^https?$/, abort: true }).refine((value) => {
    const { protocol, hostname } = new URL(value);
    return protocol === "https:" || LOCAL_HOSTS.includes(hostname);
  }),
  // The prefix refuses an administrative key, which must never reach the app.
  SUPABASE_PUBLISHABLE_KEY: z.string().startsWith("sb_publishable_"),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Call it at request time, never at module load, so that the build does not
 * need real values. Errors name the variables but never include their values.
 */
export function getEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;

  const names = [
    ...new Set(result.error.issues.map((issue) => String(issue.path[0]))),
  ];
  const details = names.map(
    (name) => `${name} (${source[name] ? "invalid" : "missing"})`,
  );
  throw new Error(`Invalid environment variables: ${details.join(", ")}`);
}
