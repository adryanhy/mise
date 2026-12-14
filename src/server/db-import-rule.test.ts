import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();

async function lint(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result?.messages.map((message) => message.ruleId);
}

const lintImport = (filePath: string, source: string) =>
  lint(filePath, `import { getDb } from "${source}";\ngetDb();\n`);

describe("database access rules", () => {
  it.each([
    ["src/app/page.tsx", "@/server/db"],
    ["src/app/page.tsx", "../server/db"],
    ["src/lib/example.ts", "../server/db.ts"],
    ["tests/integration/example.test.ts", "../../src/server/db"],
  ])("rejects %s importing %s", async (filePath, source) => {
    expect(await lintImport(filePath, source)).toEqual([
      "no-restricted-imports",
    ]);
  });

  it("accepts the import inside src/server", async () => {
    expect(await lintImport("src/server/example.ts", "./db")).toEqual([]);
  });

  const bypasses = [
    'await import("@/server/db");\n',
    'await import("../server/db.ts");\n',
    "new PrismaClient();\n",
    "new client.PrismaClient();\n",
  ];

  it.each(bypasses)("rejects %j in src outside src/server", async (code) => {
    expect(await lint("src/app/page.tsx", code)).toEqual([
      "no-restricted-syntax",
    ]);
  });

  it.each(bypasses)("accepts %j inside src/server", async (code) => {
    expect(await lint("src/server/example.ts", code)).toEqual([]);
  });

  it("accepts the dynamic import of another module", async () => {
    const code = 'await import("@/server/with-store");\n';
    expect(await lint("src/app/page.tsx", code)).toEqual([]);
  });
}, 30_000);
