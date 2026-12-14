import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();

async function lintImport(filePath: string, source: string) {
  const [result] = await eslint.lintText(
    `import { getDb } from "${source}";\ngetDb();\n`,
    { filePath },
  );
  return result?.messages.map((message) => message.ruleId);
}

describe("db.ts import rule", () => {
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
}, 30_000);
