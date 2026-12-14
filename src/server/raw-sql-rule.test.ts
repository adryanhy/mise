/* eslint-disable no-restricted-syntax -- the samples are the SQL that lint refuses */
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();

const PAGE = "src/app/page.tsx";
const SERVER = "src/server/example.ts";
const DB = "src/server/db.ts";
const WITH_STORE = "src/server/with-store.ts";

async function lint(filePath: string, code: string) {
  const [result] = await eslint.lintText(`${code}\n`, { filePath });
  return result?.messages.map((message) => message.ruleId);
}

const samples = [
  "await tx.$queryRawUnsafe(sql);",
  "await tx.$executeRawUnsafe(sql);",
  'await tx["$queryRawUnsafe"](sql);',
  "await tx[`$queryRawUnsafe`](sql);",
  'await tx[["$query", "RawUnsafe"].join("")](sql);',
  "const { $executeRawUnsafe: run } = tx; await run(sql);",
  "await tx.$queryRaw`SELECT set_config('a.b', ${id}, true)`;",
  "await tx.$queryRaw`SELECT SET_CONFIG('a.b', ${id}, true)`;",
  "await tx.$queryRaw(Prisma.sql([\"SELECT set_config('a.b', 'x', true)\"]));",
  "await tx.$executeRaw`SET LOCAL app.store_id = 'x'`;",
  "await tx.$executeRaw`SET LOCAL app.user_id = 'x'`;",
  'await tx.$executeRaw`SET LOCAL "app"."store_id" = \'x\'`;',
  "await tx.$queryRaw(Prisma.raw(text));",
  "await tx.$queryRaw`SELECT ${Prisma.raw(text)}`;",
  'await tx.$queryRaw(Prisma["raw"](text));',
  "await tx.$queryRaw(Prisma[`raw`](text));",
  "await tx.$queryRaw(client.Prisma.raw(text));",
  "const { raw } = Prisma; await tx.$queryRaw(raw(text));",
  "await tx.$queryRaw(Prisma.sql([text]));",
  "await tx.$queryRaw(Prisma?.sql([text]));",
  'await tx.$queryRaw(Prisma["sql"]([text]));',
  "await tx.$queryRaw(Prisma[`sql`]([text]));",
  "await tx.$queryRaw(client.Prisma.sql([text]));",
  "const { sql: run } = Prisma; await tx.$queryRaw(run([text]));",
  "const run = Prisma.sql; await tx.$queryRaw(run([text]));",
  "await tx.$queryRaw(Prisma.sql.call(null, [text]));",
  "await tx.$queryRaw(new Prisma.Sql([text], []));",
  "await tx.$queryRaw`SELECT ${Prisma.join(ids, text)}`;",
];

describe("raw SQL rules", () => {
  it.each([PAGE, SERVER, DB].flatMap((file) => samples.map((s) => [file, s])))(
    "rejects in %s: %s",
    async (filePath, code) => {
      expect(await lint(filePath, code)).toContain("no-restricted-syntax");
    },
  );

  it.each([
    ...samples.map((sample) => [WITH_STORE, sample]),
    [SERVER, "await tx.$queryRaw`SELECT name FROM app.store`;"],
    [SERVER, "await tx.$queryRaw(Prisma.sql`SELECT ${id}`);"],
    [SERVER, "await tx.$queryRaw(Prisma.sql`SELECT ${Prisma.join(ids)}`);"],
    [SERVER, "show(String.raw`text`, names.join(', '));"],
    [PAGE, 'const label = "user_id"; show(label);'],
    ["tests/example.test.ts", samples[6]],
  ])("accepts in %s: %s", async (filePath, code) => {
    expect(await lint(filePath, code)).not.toContain("no-restricted-syntax");
  });
}, 30_000);
