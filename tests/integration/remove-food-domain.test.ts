import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import {
  createLocalAdminClient,
  localDatabaseUrl,
} from "../../prisma/local-admin";

const MIGRATION = "20261224180000_remove_food_domain";

// Its own database: the shared one already has every migration.
const name = `mise_test_${randomUUID().replaceAll("-", "")}`;
const url = localDatabaseUrl("DATABASE_MIGRATION_URL");
url.pathname = `/${name}`;

let server: PrismaClient;
let db: PrismaClient;

const migrate = (migration: string) =>
  execFileSync(
    process.execPath,
    [
      "node_modules/prisma/build/index.js",
      "db",
      "execute",
      "--file",
      `prisma/migrations/${migration}/migration.sql`,
    ],
    {
      env: { ...process.env, DATABASE_MIGRATION_URL: url.href },
      stdio: "pipe",
    },
  );

beforeAll(async () => {
  server = createLocalAdminClient();
  await server.$executeRawUnsafe(`CREATE DATABASE ${name}`);
  db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.href }),
  });
  const older = readdirSync("prisma/migrations")
    .filter((entry) => /^\d/.test(entry) && entry < MIGRATION)
    .sort();
  for (const migration of older) migrate(migration);
}, 60_000);

afterAll(async () => {
  await db?.$disconnect();
  await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${name}`);
  await server.$disconnect();
});

it("removes the food data and keeps closed days closed", async () => {
  const [store, product, variant, order] = Array.from({ length: 4 }, () =>
    randomUUID(),
  );
  for (const sql of [
    `INSERT INTO app.store (id, name, pix_key_type, pix_key, capacity_mode)
     VALUES ('${store}', 'Loja', 'email', 'loja@example.com', 'units')`,
    `INSERT INTO app.store_member (user_id, store_id)
     VALUES ('${randomUUID()}', '${store}')`,
    `INSERT INTO app.store_weekday (store_id, weekday, capacity, opens_at, closes_at)
     VALUES ('${store}', 0, NULL, NULL, NULL),
            ('${store}', 1, NULL, '09:00', '18:00'),
            ('${store}', 2, 0, '09:00', '18:00'),
            ('${store}', 3, 5, '09:00', '18:00'),
            ('${store}', 4, 5, NULL, NULL)`,
    `INSERT INTO app.capacity_exception (store_id, date, capacity)
     VALUES ('${store}', '2026-12-25', 0)`,
    `INSERT INTO app.product (id, store_id, name, lead_days, allows_delivery)
     VALUES ('${product}', '${store}', 'Bolo', 1, false)`,
    `INSERT INTO app.product_variant (id, store_id, product_id, price_cents)
     VALUES ('${variant}', '${store}', '${product}', 5000)`,
    `INSERT INTO app."order" (id, store_id, fulfillment_date, fulfillment_time,
       fulfillment_type, delivery_fee_cents, total_cents, deposit_cents, acceptance_key)
     VALUES ('${order}', '${store}', '2026-12-30', '10:00', 'pickup', 0, 5000, 2500, 'x')`,
    `INSERT INTO app.order_item (store_id, order_id, variant_id, quantity,
       product_name, unit_price_cents, agenda_weight)
     VALUES ('${store}', '${order}', '${variant}', 1, 'Bolo', 5000, 1)`,
  ]) {
    await db.$executeRawUnsafe(sql);
  }

  migrate(MIGRATION);

  expect(
    await db.$queryRaw`
      SELECT weekday, opens_at::text AS "from", closes_at::text AS "to"
      FROM app.store_weekday ORDER BY weekday
    `,
  ).toEqual([
    { weekday: 0, from: null, to: null },
    { weekday: 1, from: null, to: null },
    { weekday: 2, from: null, to: null },
    { weekday: 3, from: "09:00:00", to: "18:00:00" },
    { weekday: 4, from: null, to: null },
  ]);
  expect(await db.store.findMany({ select: { id: true, name: true } })).toEqual(
    [{ id: store, name: "Loja" }],
  );
  expect(await db.storeMember.count()).toBe(1);
  expect(
    await db.$queryRaw`
      SELECT relname::text AS name FROM pg_class
      WHERE relnamespace = 'app'::regnamespace AND relkind = 'r' ORDER BY 1
    `,
  ).toEqual(
    ["store", "store_member", "store_weekday"].map((name) => ({ name })),
  );
  expect(
    await db.$queryRaw`
      SELECT typname::text FROM pg_type
      WHERE typnamespace = 'app'::regnamespace AND typtype = 'e'
    `,
  ).toEqual([]);
}, 60_000);
