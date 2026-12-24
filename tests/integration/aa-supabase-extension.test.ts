import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
it("the migration role of Supabase can create the extension", () => {
  const name = execFileSync("docker", ["ps", "--format", "{{.Names}}"]).toString().split("\n").find((n) => n.startsWith("supabase_db"));
  const out = execFileSync("docker", ["exec", name!, "psql", "-U", "postgres", "-h", "127.0.0.1", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c",
    `SELECT version(), current_user, rolsuper FROM pg_roles WHERE rolname = current_user`, "-c", `CREATE SCHEMA IF NOT EXISTS "extensions"`, "-c", `CREATE EXTENSION IF NOT EXISTS "btree_gist" WITH SCHEMA "extensions"`, "-c",
    `CREATE TEMP TABLE x (s uuid, a timestamptz, b timestamptz, EXCLUDE USING gist (s WITH =, tstzrange(a, b) WITH &&))`, "-c", "SELECT 'created-ok' AS r"], { env: { ...process.env, PGPASSWORD: "postgres" }, stdio: "pipe" }).toString();
  console.log(out);
  expect(out).toContain("created-ok");
});
