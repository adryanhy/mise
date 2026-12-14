import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/lib/env";

describe("database connection", () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: getEnv().DATABASE_URL }),
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("runs SELECT 1", async () => {
    const rows = await prisma.$queryRaw`SELECT 1 AS result`;

    expect(rows).toEqual([{ result: 1 }]);
  });
});
