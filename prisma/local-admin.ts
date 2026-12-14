import { existsSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.ts";

if (existsSync(".env")) process.loadEnvFile(".env");

const LOCAL_HOSTS = ["127.0.0.1", "localhost", "[::1]"];

/** Reads a database URL and refuses any server outside this machine. */
export function localDatabaseUrl(
  name: "DATABASE_URL" | "DATABASE_MIGRATION_URL",
): URL {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing`);
  if (!URL.canParse(value)) throw new Error(`${name} is invalid`);

  const url = new URL(value);
  // The "host" parameter would override the host name checked here.
  if (!LOCAL_HOSTS.includes(url.hostname) || url.searchParams.has("host")) {
    throw new Error(`${name} must point to a local database`);
  }
  return url;
}

/** Administrative client for local setup and tests. Never use it in the app. */
export function createLocalAdminClient(): PrismaClient {
  const connectionString = localDatabaseUrl("DATABASE_MIGRATION_URL").href;
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}
