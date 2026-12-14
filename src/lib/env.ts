import "server-only";
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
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
