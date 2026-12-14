import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();

const PAGE = "src/app/page.tsx";
const SERVER = "src/server/example.ts";
const WITH_STORE = "src/server/with-store.ts";

const IMPORTS = "no-restricted-imports";
const SYNTAX = "no-restricted-syntax";

async function lint(filePath: string, code: string) {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });
  return result?.messages.map((message) => message.ruleId);
}

const importDb = (source: string) =>
  `import { getDb } from "${source}"; getDb();`;

describe("database access rules", () => {
  it.each([
    // db.ts outside src/server
    [IMPORTS, PAGE, importDb("@/server/db")],
    [IMPORTS, PAGE, importDb("../server/db")],
    [IMPORTS, PAGE, importDb("@/server/./db")],
    [IMPORTS, PAGE, importDb("../server/../server/db")],
    [IMPORTS, PAGE, 'export { getDb } from "@/server/db";'],
    [IMPORTS, "src/lib/example.ts", importDb("../server/db.ts")],
    [IMPORTS, "src/proxy.ts", importDb("./server/db")],
    [IMPORTS, "tests/example.test.ts", importDb("../src/server/db")],
    [IMPORTS, "tests/example.test.ts", importDb("../src/server/./db")],
    [SYNTAX, PAGE, 'await import("@/server/db");'],
    [SYNTAX, PAGE, 'await import("../server/db.ts");'],
    [SYNTAX, PAGE, 'await import("@/server/./db");'],
    // Sources that lint cannot check
    [SYNTAX, PAGE, "await import(`@/server/db`);"],
    [SYNTAX, PAGE, 'await import("@/server/" + "db");'],
    [SYNTAX, PAGE, 'const path = "@/server/db"; await import(path);'],
    // Prisma client outside src/server
    [
      IMPORTS,
      PAGE,
      'import { PrismaClient as Db } from "@/generated/prisma/client"; new Db();',
    ],
    [
      IMPORTS,
      PAGE,
      'import { PrismaClient as Db } from "../generated/prisma/client"; new Db();',
    ],
    [
      IMPORTS,
      PAGE,
      'import { PrismaClient as Db } from "@/./generated/prisma/client"; new Db();',
    ],
    [
      IMPORTS,
      PAGE,
      'import type { Store } from "@/generated/prisma/client"; export type S = Store;',
    ],
    [SYNTAX, PAGE, 'await import("@/generated/prisma/client");'],
    [SYNTAX, PAGE, "new PrismaClient();"],
    [SYNTAX, PAGE, "new client.PrismaClient();"],
    // db.ts inside src/server
    [IMPORTS, SERVER, importDb("./db")],
    [IMPORTS, SERVER, importDb("././db")],
    [IMPORTS, SERVER, importDb("./db.ts")],
    [IMPORTS, SERVER, importDb("@/server/db")],
    [IMPORTS, "src/server/catalog/example.ts", importDb("../db")],
    [IMPORTS, "src/server/example.test.ts", importDb("./db")],
    [SYNTAX, SERVER, 'await import("./db");'],
    [SYNTAX, SERVER, "await import(`./db`);"],
  ])("%s rejects in %s: %s", async (rule, filePath, code) => {
    expect(await lint(filePath, code)).toEqual([rule]);
  });

  it.each([
    [WITH_STORE, importDb("./db")],
    [SERVER, 'import { withUserStore } from "./with-store"; withUserStore;'],
    [
      "src/server/db.ts",
      'import { PrismaClient } from "@/generated/prisma/client"; new PrismaClient();',
    ],
    [PAGE, 'await import("@/server/with-store");'],
    [PAGE, 'await import("@/lib/env");'],
    [PAGE, 'import { feedback } from "@/lib/feedback"; feedback();'],
    [PAGE, 'import { list } from "@/lib/generated-list"; list();'],
    [
      "tests/example.test.ts",
      'import { PrismaClient } from "@/generated/prisma/client"; new PrismaClient();',
    ],
  ])("accepts in %s: %s", async (filePath, code) => {
    const found = await lint(filePath, code);
    expect(found).not.toContain(IMPORTS);
    expect(found).not.toContain(SYNTAX);
  });
}, 30_000);
