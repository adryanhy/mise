import "server-only";
import { z } from "zod";

const LOCAL_HOSTS = ["127.0.0.1", "localhost", "[::1]"];

/** Passwords and tokens travel to it, so only a local address can be HTTP. */
const siteUrl = z.url({ protocol: /^https?$/, abort: true }).refine((value) => {
  const { protocol, hostname } = new URL(value);
  return protocol === "https:" || LOCAL_HOSTS.includes(hostname);
});

/** An empty value, as in a copied `.env.example`, counts as missing. */
const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined);

const envSchema = z.object({
  // Compared with the Origin header, which has no path and no final slash.
  APP_URL: siteUrl.refine((value) => new URL(value).origin === value),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  SUPABASE_URL: siteUrl,
  // The prefix refuses an administrative key, which must never reach the app.
  SUPABASE_PUBLISHABLE_KEY: z.string().startsWith("sb_publishable_"),
  // Lets any user replace the data of their own store with the example.
  DEMO_MODE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  // Optional, so that the panel works without the agent. A missing key makes
  // every conversation go to the reception.
  ANTHROPIC_API_KEY: optionalText,
  AI_MODEL: optionalText.transform((value) => value ?? "claude-haiku-5-5"),
  // Messages that the AI answers in a day, for each store. It limits the cost.
  AGENT_DAILY_LIMIT: optionalText
    .transform((value) => value ?? "200")
    .pipe(z.string().regex(/^\d{1,6}$/))
    .transform(Number),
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
