import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "prisma/config";
import { migrationUrl, SUPABASE_CA_FILE } from "./src/lib/database-url.ts";

if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node prisma/seed.ts",
  },
  // Optional here: `prisma generate` runs on install, without a database.
  datasource: {
    url: migrationUrl(
      process.env.DATABASE_MIGRATION_URL ?? "",
      resolve(SUPABASE_CA_FILE),
    ),
  },
});
