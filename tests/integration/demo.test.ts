import { randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { businessInstant, toDbTime } from "@/lib/business-date";
import {
  getClinic,
  listPackages,
  listProcedures,
} from "@/server/clinic/catalog";
// eslint-disable-next-line no-restricted-imports -- closes the pool that withUserStore leaves open
import { getDb } from "@/server/db";
import { resetStore } from "@/server/demo/reset";
import { freeSlots } from "@/server/schedule/slots";
import { withUserStore, type Tx } from "@/server/with-store";
import { createLocalAdminClient } from "../../prisma/local-admin";

const storeA = { id: randomUUID(), userId: randomUUID() };
const storeB = { id: randomUUID(), userId: randomUUID() };
const ids = [storeA.id, storeB.id];
/** A Tuesday. */
const NOW = businessInstant("2026-12-22", "10:12");

let admin: PrismaClient;

async function clear() {
  const where = { storeId: { in: ids } };
  await admin.message.deleteMany({ where });
  await admin.conversation.deleteMany({ where });
  await admin.appointment.deleteMany({ where });
  await admin.client.deleteMany({ where });
  await admin.package.deleteMany({ where });
  await admin.procedureProfessional.deleteMany({ where });
  await admin.procedure.deleteMany({ where });
  await admin.professional.deleteMany({ where });
  await admin.storeWeekday.deleteMany({ where });
  await admin.storeMember.deleteMany({ where });
  await admin.store.deleteMany({ where: { id: { in: ids } } });
}

/** Every row of a store, as it is. */
async function rowsOf(storeId: string) {
  const own = { where: { storeId } };
  const byId = { ...own, orderBy: { id: "asc" as const } };
  return {
    store: await admin.store.findUnique({ where: { id: storeId } }),
    members: await admin.storeMember.findMany(own),
    weekdays: await admin.storeWeekday.findMany({
      ...own,
      orderBy: { weekday: "asc" },
    }),
    professionals: await admin.professional.findMany(byId),
    procedures: await admin.procedure.findMany(byId),
    pairs: await admin.procedureProfessional.findMany({
      ...own,
      orderBy: [{ procedureId: "asc" }, { professionalId: "asc" }],
    }),
    packages: await admin.package.findMany(byId),
    clients: await admin.client.findMany(byId),
    appointments: await admin.appointment.findMany(byId),
    conversations: await admin.conversation.findMany(byId),
    messages: await admin.message.findMany(byId),
  };
}

/** The same rows, without what changes in each reset: ids and write times. */
async function stateOf(storeId: string) {
  const { store, weekdays, ...rows } = await rowsOf(storeId);
  const names = new Map(
    [...rows.professionals, ...rows.procedures, ...rows.clients].map(
      ({ id, name }) => [id, name],
    ),
  );
  for (const { id, clientId } of rows.conversations) {
    names.set(id, `talk of ${names.get(clientId)}`);
  }
  const plain = (row: object) =>
    JSON.stringify({ ...row, id: null, updatedAt: null }, (key, value) => {
      const isWriteTime =
        key === "createdAt" && ("startsAt" in row || "phone" in row);
      if (isWriteTime) return null;
      return names.get(value as string) ?? (value as unknown);
    });
  return {
    store: { ...store, updatedAt: null, scheduleUpdatedAt: null },
    weekdays,
    rows: Object.values(rows).map((list) => list.map(plain).sort()),
  };
}

beforeAll(() => {
  admin = createLocalAdminClient();
});

beforeEach(async () => {
  vi.stubEnv("DEMO_MODE", "true");
  await clear();
  for (const { id, userId } of [storeA, storeB]) {
    await admin.store.create({
      data: {
        id,
        name: "Antes",
        isDemo: true,
        members: { create: { userId } },
      },
    });
  }
  expect(await resetStore(storeB.userId, NOW)).toEqual({ ok: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await clear();
  await Promise.all([admin.$disconnect(), getDb().$disconnect()]);
});

describe("resetStore", () => {
  it("fills an empty store", async () => {
    expect(await resetStore(storeA.userId, NOW)).toEqual({ ok: true });

    const rows = await rowsOf(storeA.id);
    expect(rows.professionals).toHaveLength(2);
    expect(rows.procedures).toHaveLength(8);
    expect(rows.packages).toHaveLength(3);
    expect(rows.clients).toHaveLength(10);
    expect(rows.appointments).toHaveLength(14);
    expect(rows.conversations).toHaveLength(3);
    expect(rows.messages).toHaveLength(10);
    expect(await getClinic(storeA.userId)).toEqual({
      name: "Estúdio Exemplo",
      segment: "estetica",
      addressLine: "Rua Exemplo, 123",
      addressDistrict: "Centro",
      addressReference: null,
      phone: "(11) 90000-0000",
      slotStepMin: 30,
    });
    expect(await listPackages(storeA.userId)).toHaveLength(3);
  });

  it("leaves free times that the reception can use", async () => {
    await resetStore(storeA.userId, NOW);
    const procedures = await listProcedures(storeA.userId);
    const { id } = procedures.find(({ name }) => name === "Limpeza de pele")!;

    const slots = await freeSlots(
      storeA.userId,
      { procedureId: id, date: "2026-12-22" },
      NOW,
    );

    const ofJuliana = slots
      .filter(({ professionalName }) => professionalName === "Juliana")
      .map(({ startsAt }) => startsAt);
    for (const time of ["11:30", "13:00", "14:00", "17:30"]) {
      expect(ofJuliana).toContain(
        businessInstant("2026-12-22", time).toISOString(),
      );
    }
  });

  it("gives the same state twice in a row", async () => {
    await resetStore(storeA.userId, NOW);
    const first = await stateOf(storeA.id);

    expect(await resetStore(storeA.userId, NOW)).toEqual({ ok: true });

    expect(await stateOf(storeA.id)).toEqual(first);
  });

  it("undoes every change and erases what the demo created", async () => {
    await resetStore(storeA.userId, NOW);
    const clean = await stateOf(storeA.id);
    const versions = await admin.store.findUniqueOrThrow({
      where: { id: storeA.id },
    });

    const where = { storeId: storeA.id };
    await admin.procedure.updateMany({ where, data: { priceCents: 1 } });
    await admin.professional.updateMany({ where, data: { active: false } });
    await admin.appointment.updateMany({ where, data: { status: "missed" } });
    await admin.conversation.updateMany({
      where,
      data: { state: "with_reception", agentBusySince: NOW },
    });
    await admin.storeWeekday.updateMany({
      where,
      data: { opensAt: toDbTime("06:00"), closesAt: toDbTime("07:00") },
    });
    await admin.store.update({
      where: { id: storeA.id },
      data: {
        name: "Outro",
        addressLine: "Outra",
        addressReference: "Outra",
        phone: "1",
      },
    });
    await admin.client.create({
      data: {
        ...where,
        name: "Cliente da demo",
        phone: "(11) 90000-0099",
        conversations: {
          create: { messages: { create: { author: "client", body: "Oi" } } },
        },
      },
    });

    expect(await resetStore(storeA.userId, NOW)).toEqual({ ok: true });

    expect(await stateOf(storeA.id)).toEqual(clean);
    // Newer versions, so that a tab open on the old settings cannot save.
    const after = await admin.store.findUniqueOrThrow({
      where: { id: storeA.id },
    });
    expect(after.scheduleUpdatedAt > versions.scheduleUpdatedAt).toBe(true);
    expect(after.updatedAt > versions.updatedAt).toBe(true);
  });

  it("never touches another store", async () => {
    const before = await rowsOf(storeB.id);

    await resetStore(storeA.userId, NOW);
    await resetStore(storeA.userId, NOW);

    expect(await rowsOf(storeB.id)).toEqual(before);
  });

  it.each([undefined, "false"])(
    "deletes nothing with DEMO_MODE %j",
    async (value) => {
      vi.stubEnv("DEMO_MODE", value);
      const before = await rowsOf(storeB.id);

      expect(await resetStore(storeB.userId, NOW)).toEqual({
        ok: false,
        error: "DISABLED",
      });
      expect(await rowsOf(storeB.id)).toEqual(before);
    },
  );

  it("deletes nothing in a store that is not a demo", async () => {
    await admin.store.update({
      where: { id: storeB.id },
      data: { isDemo: false },
    });
    const before = await rowsOf(storeB.id);

    expect(await resetStore(storeB.userId, NOW)).toEqual({
      ok: false,
      error: "DISABLED",
    });
    expect(await rowsOf(storeB.id)).toEqual(before);
  });

  it("keeps everything when it fails in the middle", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const before = await rowsOf(storeB.id);

    // Only fails after the deletion.
    const result = await resetStore(storeB.userId, new Date(NaN));

    expect(result).toEqual({ ok: false, error: "FAILED" });
    expect(await rowsOf(storeB.id)).toEqual(before);
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0])).toMatch(/^Demo reset failed: \w+$/);
  });

  it("fails for a user without a store", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await resetStore(randomUUID(), NOW)).toEqual({
      ok: false,
      error: "FAILED",
    });
  });

  it("leaves one example after two resets at the same time", async () => {
    await resetStore(storeA.userId, NOW);
    const clean = await stateOf(storeA.id);

    const results = await Promise.all([
      resetStore(storeA.userId, NOW),
      resetStore(storeA.userId, NOW),
    ]);

    expect(results).toEqual([{ ok: true }, { ok: true }]);
    expect(await stateOf(storeA.id)).toEqual(clean);
  });
});

describe("the deletion without any filter", () => {
  it("reaches only the own store", async () => {
    await resetStore(storeA.userId, NOW);
    const before = await rowsOf(storeB.id);

    await withUserStore(storeA.userId, async (tx) => {
      await tx.message.deleteMany();
      await tx.conversation.deleteMany();
      await tx.appointment.deleteMany();
      await tx.client.deleteMany();
      await tx.package.deleteMany();
      await tx.procedureProfessional.deleteMany();
      await tx.procedure.deleteMany();
      await tx.professional.deleteMany();
    });

    expect((await rowsOf(storeA.id)).professionals).toEqual([]);
    expect(await rowsOf(storeB.id)).toEqual(before);
  });
});

describe("a store that is not a demo, straight in the database", () => {
  const asB = <T>(fn: (tx: Tx) => Promise<T>) =>
    withUserStore(storeB.userId, fn);

  beforeEach(async () => {
    await admin.store.update({
      where: { id: storeB.id },
      data: { isDemo: false },
    });
    // The reception can undo what is newer than 10 seconds.
    await admin.client.updateMany({
      where: { storeId: storeB.id },
      data: { createdAt: NOW },
    });
  });

  it.each<[string, (tx: Tx) => Promise<{ count: number }>]>([
    ["message", (tx) => tx.message.deleteMany()],
    ["conversation", (tx) => tx.conversation.deleteMany()],
    ["appointment", (tx) => tx.appointment.deleteMany()],
    ["client", (tx) => tx.client.deleteMany()],
    ["package", (tx) => tx.package.deleteMany()],
    ["procedure_professional", (tx) => tx.procedureProfessional.deleteMany()],
    ["procedure", (tx) => tx.procedure.deleteMany()],
    ["professional", (tx) => tx.professional.deleteMany()],
  ])("keeps every %s", async (_table, remove) => {
    const before = await rowsOf(storeB.id);

    // The policy hides the rows from DELETE, so there is no error.
    expect(await asB(remove)).toEqual({ count: 0 });
    expect(await rowsOf(storeB.id)).toEqual(before);
  });

  it.each<[string, (tx: Tx) => Promise<unknown>]>([
    [
      "professional",
      (tx) =>
        tx.professional.create({
          data: { storeId: storeB.id, name: "X", roleLabel: "X" },
        }),
    ],
    [
      "procedure",
      (tx) =>
        tx.procedure.create({
          data: {
            storeId: storeB.id,
            name: "X",
            durationMin: 30,
            priceCents: 0,
          },
        }),
    ],
    [
      "package",
      async (tx) => {
        const { id } = await tx.procedure.findFirstOrThrow();
        return tx.package.create({
          data: {
            storeId: storeB.id,
            procedureId: id,
            name: "X",
            sessionsTotal: 1,
            priceCents: 0,
          },
        });
      },
    ],
    [
      "pair of procedure and professional",
      async (tx) => {
        const procedure = await tx.procedure.findFirstOrThrow({
          where: { name: "Laser" },
        });
        const professional = await tx.professional.findFirstOrThrow({
          where: { name: "Dra. Camila" },
        });
        return tx.procedureProfessional.create({
          data: {
            storeId: storeB.id,
            procedureId: procedure.id,
            professionalId: professional.id,
          },
        });
      },
    ],
  ])("refuses a new %s", async (_name, create) => {
    await expect(asB(create)).rejects.toThrow(/row-level security/);
  });

  it("cannot turn itself into a demo", async () => {
    await expect(
      asB((tx) => tx.store.updateMany({ data: { isDemo: true } })),
    ).rejects.toThrow(/permission denied/);
  });
});
