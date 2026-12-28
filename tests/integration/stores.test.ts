import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
// eslint-disable-next-line no-restricted-imports -- inspects the pool that withUserStore leaves behind
import { getDb } from "@/server/db";
import {
  StoreAccessError,
  UnsafeDatabaseRoleError,
  withUserStore,
  type Tx,
} from "@/server/with-store";
import {
  createLocalAdminClient,
  localDatabaseUrl,
} from "../../prisma/local-admin";

const storeA = { id: randomUUID(), userId: randomUUID(), name: "Store A" };
const storeB = { id: randomUUID(), userId: randomUUID(), name: "Store B" };

let admin: PrismaClient;
// A single connection, so that consecutive transactions always share it.
let runtime: PrismaClient;

beforeAll(async () => {
  admin = createLocalAdminClient();
  runtime = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: localDatabaseUrl("DATABASE_URL").href,
      max: 1,
    }),
  });
  for (const { id, userId, name } of [storeA, storeB]) {
    await admin.store.create({
      data: { id, name, members: { create: { userId } } },
    });
  }
});

afterAll(async () => {
  const storeIds = [storeA.id, storeB.id];
  await admin.storeMember.deleteMany({ where: { storeId: { in: storeIds } } });
  await admin.store.deleteMany({ where: { id: { in: storeIds } } });
  await Promise.all([
    admin.$disconnect(),
    runtime.$disconnect(),
    getDb().$disconnect(),
  ]);
});

async function session(tx: Tx) {
  const [row] = await tx.$queryRaw<
    { role: string; pid: number; userId: string; storeId: string }[]
  >`
    SELECT current_user::text AS role,
           pg_backend_pid() AS pid,
           coalesce(current_setting('app.user_id', true), '') AS "userId",
           coalesce(current_setting('app.store_id', true), '') AS "storeId"
  `;
  if (!row) throw new Error("No session row");
  return row;
}

describe("app_runtime role", () => {
  it("is the role behind withUserStore", async () => {
    const { role } = await withUserStore(storeA.userId, session);

    expect(role).toBe("app_runtime");
  });

  it("has no elevated attribute, membership or ownership", async () => {
    const rows = await runtime.$queryRaw`
      SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication,
             (SELECT count(*)::int FROM pg_auth_members m WHERE m.member = r.oid) AS memberships,
             (SELECT count(*)::int FROM pg_class c WHERE c.relowner = r.oid) AS relations,
             (SELECT count(*)::int FROM pg_namespace n WHERE n.nspowner = r.oid) AS schemas
      FROM pg_roles r WHERE rolname = current_user
    `;

    expect(rows).toEqual([
      {
        rolsuper: false,
        rolbypassrls: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolreplication: false,
        memberships: 0,
        relations: 0,
        schemas: 0,
      },
    ]);
  });

  it("has only the privileges that the app needs", async () => {
    // Every grantee counts, except the owner. A grant to PUBLIC appears as "-".
    const tables = await admin.$queryRaw`
      SELECT c.relname::text AS "table", a.grantee::regrole::text AS grantee,
             a.privilege_type AS privilege
      FROM pg_class c, aclexplode(c.relacl) a
      WHERE c.relnamespace = 'app'::regnamespace AND a.grantee <> c.relowner
      ORDER BY 1, 2, 3
    `;
    const columns = await admin.$queryRaw`
      SELECT c.relname::text AS "table", a.grantee::regrole::text AS grantee,
             a.privilege_type AS privilege,
             array_agg(t.attname::text ORDER BY t.attname::text COLLATE "C") AS columns
      FROM pg_attribute t
      JOIN pg_class c ON c.oid = t.attrelid, aclexplode(t.attacl) a
      WHERE c.relnamespace = 'app'::regnamespace AND a.grantee <> c.relowner
      GROUP BY 1, 2, 3
      ORDER BY 1, 2, 3
    `;

    const grantee = "app_runtime";
    // In the own store. The first four, only in a demo.
    const deletes = [
      "appointment",
      "client",
      "conversation",
      "message",
      "package",
      "procedure",
      "procedure_professional",
      "professional",
    ];
    expect(tables).toEqual(
      [
        "appointment",
        "client",
        "conversation",
        "message",
        "package",
        "procedure",
        "procedure_professional",
        "professional",
        "store",
        "store_member",
        "store_weekday",
      ].flatMap((table) =>
        [...(deletes.includes(table) ? ["DELETE"] : []), "SELECT"].map(
          (privilege) => ({ table, grantee, privilege }),
        ),
      ),
    );
    expect(columns).toEqual(
      [
        [
          "appointment",
          "INSERT",
          "client_id created_at ends_at package_label procedure_id professional_id reminder_sent_at source starts_at status store_id updated_at",
        ],
        ["appointment", "UPDATE", "reminder_sent_at status updated_at"],
        ["client", "INSERT", "created_at name phone store_id"],
        [
          "conversation",
          "INSERT",
          "agent_busy_since client_id handoff_reason last_message_at state store_id",
        ],
        [
          "conversation",
          "UPDATE",
          "agent_busy_since handed_back_at handoff_reason last_message_at state",
        ],
        [
          "message",
          "INSERT",
          "author author_name body conversation_id created_at store_id",
        ],
        [
          "package",
          "INSERT",
          "name price_cents procedure_id sessions_total store_id",
        ],
        ["package", "UPDATE", "name price_cents procedure_id sessions_total"],
        [
          "procedure",
          "INSERT",
          "active duration_min name price_cents store_id",
        ],
        ["procedure", "UPDATE", "active duration_min name price_cents"],
        [
          "procedure_professional",
          "INSERT",
          "active procedure_id professional_id store_id",
        ],
        ["procedure_professional", "UPDATE", "active"],
        ["professional", "INSERT", "active name role_label store_id"],
        ["professional", "UPDATE", "active name role_label"],
        [
          "store",
          "UPDATE",
          "address_district address_line address_reference agent_answers agent_day name phone schedule_updated_at updated_at",
        ],
        ["store_weekday", "INSERT", "closes_at opens_at store_id weekday"],
        ["store_weekday", "UPDATE", "closes_at opens_at"],
      ].map(([table, privilege, names]) => ({
        table,
        grantee,
        privilege,
        columns: names?.split(" "),
      })),
    );
  });

  it("cannot run DDL", async () => {
    await expect(
      runtime.$executeRaw`CREATE TABLE app.forbidden (id int)`,
    ).rejects.toThrow(/permission denied|permissão negada/);
    await expect(
      runtime.$executeRaw`ALTER TABLE app.store DISABLE ROW LEVEL SECURITY`,
    ).rejects.toThrow(/must be owner|deve ser/);
  });

  it("is the only role besides the owner with access to the schema", async () => {
    const rows = await admin.$queryRaw`
      SELECT DISTINCT a.grantee::regrole::text AS grantee
      FROM pg_namespace n, aclexplode(n.nspacl) a
      WHERE n.nspname = 'app' AND a.grantee <> n.nspowner
    `;

    expect(rows).toEqual([{ grantee: "app_runtime" }]);
  });
});

async function expectRefusal() {
  const fn = vi.fn(async () => {});
  const error: unknown = await withUserStore(storeA.userId, fn).catch(
    (reason: unknown) => reason,
  );

  expect(error).toBeInstanceOf(UnsafeDatabaseRoleError);
  expect(String(error)).not.toMatch(/postgres|127\.0\.0\.1|localhost/);
  expect(fn).not.toHaveBeenCalled();
}

describe("connection guard", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refuses an administrative connection", async () => {
    // getDb keeps its client in this global.
    vi.stubGlobal("prisma", admin);

    await expectRefusal();
  });

  it("refuses another role, even without elevated attributes", async () => {
    const other = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: localDatabaseUrl("DATABASE_MIGRATION_URL").href,
        options: "-c role=pg_read_all_data",
      }),
    });
    vi.stubGlobal("prisma", other);

    try {
      expect((await other.$transaction(session)).role).toBe("pg_read_all_data");
      await expectRefusal();
    } finally {
      await other.$disconnect();
    }
  });

  // These change the role for the whole server, so test files do not run in
  // parallel (see vitest.config.mts).
  it.each([
    [
      "SUPERUSER",
      () => admin.$executeRaw`ALTER ROLE app_runtime SUPERUSER`,
      () => admin.$executeRaw`ALTER ROLE app_runtime NOSUPERUSER`,
    ],
    [
      "BYPASSRLS",
      () => admin.$executeRaw`ALTER ROLE app_runtime BYPASSRLS`,
      () => admin.$executeRaw`ALTER ROLE app_runtime NOBYPASSRLS`,
    ],
    [
      "CREATEROLE",
      () => admin.$executeRaw`ALTER ROLE app_runtime CREATEROLE`,
      () => admin.$executeRaw`ALTER ROLE app_runtime NOCREATEROLE`,
    ],
    [
      "CREATEDB",
      () => admin.$executeRaw`ALTER ROLE app_runtime CREATEDB`,
      () => admin.$executeRaw`ALTER ROLE app_runtime NOCREATEDB`,
    ],
    [
      "REPLICATION",
      () => admin.$executeRaw`ALTER ROLE app_runtime REPLICATION`,
      () => admin.$executeRaw`ALTER ROLE app_runtime NOREPLICATION`,
    ],
    [
      "membership in another role",
      () => admin.$executeRaw`GRANT pg_read_all_data TO app_runtime`,
      () => admin.$executeRaw`REVOKE pg_read_all_data FROM app_runtime`,
    ],
  ])("refuses app_runtime with %s", async (_privilege, grant, revoke) => {
    try {
      await grant();
      await expectRefusal();
    } finally {
      await revoke();
    }

    // The same pool works again, so the check is not cached.
    const { role } = await withUserStore(storeA.userId, session);
    expect(role).toBe("app_runtime");
  });
});

describe("ownership guard", () => {
  // Ownership rewrites the privileges of an object, so restoring the owner also
  // needs the original grants. This proves that nothing was left behind.
  const ownership = () => admin.$queryRaw`
    SELECT (SELECT (datdba::regrole::text, datacl::text)::text FROM pg_database
            WHERE datname = current_database()) AS database,
           (SELECT (nspowner::regrole::text, nspacl::text)::text FROM pg_namespace
            WHERE nspname = 'app') AS schema,
           (SELECT array_agg((relname, relowner::regrole, relacl)::text ORDER BY relname)
            FROM pg_class WHERE relnamespace = 'app'::regnamespace) AS relations
  `;

  it.each([
    [
      "the schema",
      () => [admin.$executeRaw`ALTER SCHEMA app OWNER TO app_runtime`],
      () => [
        admin.$executeRaw`ALTER SCHEMA app OWNER TO CURRENT_USER`,
        admin.$executeRaw`GRANT USAGE ON SCHEMA app TO app_runtime`,
      ],
    ],
    [
      "a table",
      () => [
        admin.$executeRaw`CREATE TABLE app.owned (id int)`,
        admin.$executeRaw`ALTER TABLE app.owned OWNER TO app_runtime`,
      ],
      () => [admin.$executeRaw`DROP TABLE app.owned`],
    ],
    [
      "a function",
      () => [
        admin.$executeRaw`CREATE FUNCTION app.owned() RETURNS int LANGUAGE sql AS 'SELECT 1'`,
        admin.$executeRaw`ALTER FUNCTION app.owned() OWNER TO app_runtime`,
      ],
      () => [admin.$executeRaw`DROP FUNCTION app.owned()`],
    ],
    [
      "the database",
      () => [
        admin.$executeRaw`
          DO $$ BEGIN
            EXECUTE format('ALTER DATABASE %I OWNER TO app_runtime', current_database());
          END $$
        `,
      ],
      () => [
        admin.$executeRaw`
          DO $$ BEGIN
            EXECUTE format('ALTER DATABASE %I OWNER TO CURRENT_USER', current_database());
          END $$
        `,
      ],
    ],
  ])(
    "refuses app_runtime as the owner of %s",
    async (_object, own, restore) => {
      const before = await ownership();
      await admin.$transaction(own());
      try {
        await expectRefusal();
      } finally {
        await admin.$transaction(restore());
      }

      expect(await ownership()).toEqual(before);
      const { role } = await withUserStore(storeA.userId, session);
      expect(role).toBe("app_runtime");
    },
  );
});

describe("store isolation", () => {
  it("reads only the own store and membership without any filter", async () => {
    const result = await withUserStore(storeA.userId, async (tx, storeId) => ({
      storeId,
      stores: await tx.store.findMany({ select: { id: true } }),
      members: await tx.storeMember.findMany(),
      raw: await tx.$queryRaw`SELECT id::text FROM app.store`,
    }));

    expect(result).toEqual({
      storeId: storeA.id,
      stores: [{ id: storeA.id }],
      members: [{ userId: storeA.userId, storeId: storeA.id }],
      raw: [{ id: storeA.id }],
    });
  });

  it("does not find the other store by its id", async () => {
    const found = await withUserStore(storeA.userId, (tx) =>
      tx.store.findUnique({ where: { id: storeB.id } }),
    );

    expect(found).toBeNull();
  });

  it("updates only the own store without any filter", async () => {
    const changed = new Date("2030-01-01T00:00:00Z");
    const { count } = await withUserStore(storeA.userId, (tx) =>
      tx.store.updateMany({ data: { scheduleUpdatedAt: changed } }),
    );

    expect(count).toBe(1);
    const stores = await admin.store.findMany({
      where: { scheduleUpdatedAt: changed },
      select: { id: true },
    });
    expect(stores).toEqual([{ id: storeA.id }]);
  });

  it("does not update the other store by its id", async () => {
    const { count } = await withUserStore(storeA.userId, (tx) =>
      tx.store.updateMany({
        where: { id: storeB.id },
        data: { name: "Changed" },
      }),
    );

    expect(count).toBe(0);
    const other = await admin.store.findUnique({ where: { id: storeB.id } });
    expect(other?.name).toBe(storeB.name);
  });

  it.each([
    ["delete stores", (tx: Tx) => tx.store.deleteMany()],
    ["delete memberships", (tx: Tx) => tx.storeMember.deleteMany()],
    ["create a store", (tx: Tx) => tx.store.create({ data: { name: "New" } })],
    [
      "join the other store",
      (tx: Tx) => tx.storeMember.updateMany({ data: { storeId: storeB.id } }),
    ],
    [
      "change the store id",
      (tx: Tx) => tx.store.updateMany({ data: { id: randomUUID() } }),
    ],
  ])("cannot %s", async (_action, run) => {
    await expect(
      withUserStore<unknown>(storeA.userId, (tx) => run(tx)),
    ).rejects.toThrow(/denied|negada/);

    const count = await admin.storeMember.count({
      where: {
        OR: [storeA, storeB].map(({ id, userId }) => ({ storeId: id, userId })),
      },
    });
    expect(count).toBe(2);
  });

  it("rejects a user without a store and never runs the callback", async () => {
    let called = false;

    await expect(
      withUserStore(randomUUID(), async () => {
        called = true;
      }),
    ).rejects.toBeInstanceOf(StoreAccessError);
    expect(called).toBe(false);
  });

  it.each(["", "not-a-uuid"])("fails for the user id %j", async (userId) => {
    await expect(withUserStore(userId, session)).rejects.toThrow();
  });
});

describe("transaction context", () => {
  it("returns no rows without context", async () => {
    expect(await runtime.store.findMany()).toEqual([]);
    expect(await runtime.storeMember.findMany()).toEqual([]);
  });

  it("returns no rows with an empty context", async () => {
    const stores = await runtime.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.store_id', '', true)`;
      return tx.store.findMany();
    });

    expect(stores).toEqual([]);
  });

  it("fails with a malformed store id", async () => {
    await expect(
      runtime.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('app.store_id', 'not-a-uuid', true)`;
        return tx.store.findMany();
      }),
    ).rejects.toThrow(/uuid/);
  });

  it("is not inherited by the next transaction on the same connection", async () => {
    const first = await runtime.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.store_id', ${storeA.id}, true)`;
      return { ...(await session(tx)), stores: await tx.store.count() };
    });
    const second = await runtime.$transaction(async (tx) => ({
      ...(await session(tx)),
      stores: await tx.store.count(),
    }));

    expect(first).toMatchObject({ storeId: storeA.id, stores: 1 });
    expect(second).toMatchObject({ pid: first.pid, storeId: "", stores: 0 });
  });

  it("changes with the user when withUserStore reuses a connection", async () => {
    const first = await withUserStore(storeA.userId, session);
    const second = await withUserStore(storeB.userId, session);

    expect(second.pid).toBe(first.pid);
    expect(first).toMatchObject({ userId: storeA.userId, storeId: storeA.id });
    expect(second).toMatchObject({ userId: storeB.userId, storeId: storeB.id });
  });

  it("does not stay on the connection after withUserStore", async () => {
    const { pid } = await withUserStore(storeA.userId, session);
    const after = await getDb().$transaction(session);

    expect(after).toMatchObject({ pid, userId: "", storeId: "" });
  });

  it("is rolled back and cleared when the callback fails", async () => {
    let failedPid = 0;
    await expect(
      withUserStore(storeB.userId, async (tx) => {
        failedPid = (await session(tx)).pid;
        await tx.store.updateMany({ data: { name: "Changed" } });
        throw new Error("callback failed");
      }),
    ).rejects.toThrow("callback failed");

    const other = await admin.store.findUnique({ where: { id: storeB.id } });
    expect(other?.name).toBe(storeB.name);

    const after = await getDb().$transaction(session);
    expect(after).toMatchObject({ pid: failedPid, userId: "", storeId: "" });
  });
});

describe("row level security catalog", () => {
  // Every relation counts, also views, except the Prisma history table. A new
  // table fails this test until it has ENABLE and FORCE.
  const unprotected = (db: Tx) => db.$queryRaw<{ name: string }[]>`
    SELECT relname::text AS name
    FROM pg_class
    WHERE relnamespace = 'app'::regnamespace
      AND relkind IN ('r', 'p', 'v', 'm', 'f')
      AND relname <> '_prisma_migrations'
      AND NOT (relrowsecurity AND relforcerowsecurity)
    ORDER BY 1
  `;

  it("is enabled and forced on every table", async () => {
    expect(await unprotected(admin)).toEqual([]);
  });

  it("detects a table with ENABLE but without FORCE", async () => {
    const rollback = new Error("rollback");
    let found: unknown;
    await expect(
      admin.$transaction(async (tx) => {
        await tx.$executeRaw`CREATE TABLE app.unprotected (id int)`;
        await tx.$executeRaw`ALTER TABLE app.unprotected ENABLE ROW LEVEL SECURITY`;
        found = await unprotected(tx);
        throw rollback;
      }),
    ).rejects.toBe(rollback);

    expect(found).toEqual([{ name: "unprotected" }]);
  });
});

describe("store constraints", () => {
  it.each(["x", "é".repeat(80)])(
    "accepts a name inside the limits (%#)",
    async (name) => {
      const { count } = await withUserStore(storeA.userId, (tx) =>
        tx.store.updateMany({ data: { name } }),
      );

      expect(count).toBe(1);
    },
  );

  it.each(["", "x".repeat(81)])(
    "store_name_length rejects a name outside the limits (%#)",
    async (name) => {
      await expect(
        withUserStore(storeA.userId, (tx) =>
          tx.store.updateMany({ data: { name } }),
        ),
      ).rejects.toThrow("store_name_length");
    },
  );
});
