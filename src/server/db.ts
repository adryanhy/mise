import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/lib/env";

// Kept on globalThis so that hot reload does not open a new pool each time.
const cache = globalThis as typeof globalThis & { prisma?: PrismaClient };

/** Created on first use, so that the build does not need a database. */
export function getDb(): PrismaClient {
  cache.prisma ??= new PrismaClient({
    adapter: new PrismaPg({ connectionString: getEnv().DATABASE_URL }),
  });
  return cache.prisma;
}
