import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Optional here: `prisma generate` runs on install, without a database.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
