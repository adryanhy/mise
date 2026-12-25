import { randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
// eslint-disable-next-line no-restricted-imports -- calls the function as app_runtime
import { getDb } from "@/server/db";
import { createLocalAdminClient } from "../../prisma/local-admin";

const demo = randomUUID();
const otherDemo = randomUUID();
const real = randomUUID();
const ids = [demo, otherDemo, real];
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The function uses the clock of the database, so these are close to the limit. */
const ago = (ms: number) => new Date(Date.now() - ms);
const OLD = () => ago(DAY + 5 * MINUTE);
const RECENT = () => ago(DAY - 5 * MINUTE);

let admin: PrismaClient;
const cleanUp = () =>
  admin.$executeRaw`SELECT app.forget_old_demo_talk()`.then(() => undefined);

async function clear() {
  const where = { storeId: { in: ids } };
  await admin.message.deleteMany({ where });
  await admin.conversation.deleteMany({ where });
  await admin.appointment.deleteMany({ where });
  await admin.client.deleteMany({ where });
  await admin.procedureProfessional.deleteMany({ where });
  await admin.procedure.deleteMany({ where });
  await admin.professional.deleteMany({ where });
}

const addClient = (storeId: string, createdAt: Date) =>
  admin.client.create({
    data: {
      storeId,
      name: "Cliente Exemplo",
      phone: "(11) 90000-0050",
      createdAt,
    },
  });

/** A client with one conversation, and a message at each of these times. */
async function addTalk(storeId: string, ...times: Date[]) {
  const { id: clientId } = await addClient(storeId, times[0]!);
  const { id: conversationId } = await admin.conversation.create({
    data: { storeId, clientId, lastMessageAt: times.at(-1)! },
  });
  await admin.message.createMany({
    data: times.map((createdAt) => ({
      storeId,
      conversationId,
      author: "client" as const,
      body: "Oi",
      createdAt,
    })),
  });
}

const count = async (storeId: string) => {
  const where = { storeId };
  return {
    messages: await admin.message.count({ where }),
    conversations: await admin.conversation.count({ where }),
    clients: await admin.client.count({ where }),
  };
};
const NONE = { messages: 0, conversations: 0, clients: 0 };
const ONE = { messages: 1, conversations: 1, clients: 1 };

beforeAll(async () => {
  admin = createLocalAdminClient();
  await admin.store.createMany({
    data: ids.map((id) => ({ id, name: "Exemplo" })),
  });
});

beforeEach(async () => {
  for (const id of ids) {
    await admin.store.update({ where: { id }, data: { isDemo: id !== real } });
  }
});

afterEach(clear);

afterAll(async () => {
  await clear();
  await admin.store.deleteMany({ where: { id: { in: ids } } });
  await Promise.all([admin.$disconnect(), getDb().$disconnect()]);
});

describe("app.forget_old_demo_talk", () => {
  it("erases the talk older than 24 hours in every demo store", async () => {
    await addTalk(demo, OLD());
    await addTalk(otherDemo, OLD());
    await cleanUp();
    expect(await count(demo)).toEqual(NONE);
    expect(await count(otherDemo)).toEqual(NONE);
  });

  it("keeps what is recent", async () => {
    await addTalk(demo, RECENT());
    // Only the first message of this one is old.
    await addTalk(otherDemo, OLD(), RECENT());
    await cleanUp();
    expect(await count(demo)).toEqual(ONE);
    expect(await count(otherDemo)).toEqual(ONE);
  });

  it("never touches a store that is not a demo", async () => {
    await addTalk(real, OLD());
    await addClient(real, OLD());
    await cleanUp();
    expect(await count(real)).toEqual({ ...ONE, clients: 2 });
  });

  it("erases only the old clients without an appointment", async () => {
    await addClient(demo, OLD());
    const recent = await addClient(demo, RECENT());
    const booked = await addClient(demo, OLD());
    const storeId = demo;
    const { id: procedureId } = await admin.procedure.create({
      data: { storeId, name: "Exemplo", durationMin: 30, priceCents: 100 },
    });
    const { id: professionalId } = await admin.professional.create({
      data: { storeId, name: "Exemplo", roleLabel: "Exemplo" },
    });
    await admin.procedureProfessional.create({
      data: { storeId, procedureId, professionalId },
    });
    await admin.appointment.create({
      data: {
        storeId,
        clientId: booked.id,
        procedureId,
        professionalId,
        startsAt: new Date("2026-01-05T12:00:00Z"),
        endsAt: new Date("2026-01-05T12:30:00Z"),
        source: "seed",
      },
    });
    await cleanUp();
    const left = await admin.client.findMany({ where: { storeId } });
    expect(left.map(({ id }) => id).sort()).toEqual(
      [recent.id, booked.id].sort(),
    );
  });

  it("waits for the lock, and spares a store that stops being a demo", async () => {
    await addTalk(demo, OLD());
    let cleaning: Promise<void> | undefined;
    await admin.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM app.store WHERE id = ${demo}::uuid FOR UPDATE`;
      cleaning = cleanUp();
      await expect
        .poll(
          // Not in the transaction, which would see the same activity every time.
          () => admin.$queryRaw`
            SELECT 1 AS waiting FROM pg_stat_activity
            WHERE wait_event_type = 'Lock' AND query LIKE '%forget_old_demo_talk%'
          `,
        )
        .toEqual([{ waiting: 1 }]);
      expect(await tx.message.count({ where: { storeId: demo } })).toBe(1);
      await tx.store.update({ where: { id: demo }, data: { isDemo: false } });
    });
    await cleaning;
    expect(await count(demo)).toEqual(ONE);
  });

  it("cannot be called by app_runtime", async () => {
    await addTalk(demo, OLD());
    await expect(
      getDb().$executeRaw`SELECT app.forget_old_demo_talk()`,
    ).rejects.toThrow(/permission denied for function forget_old_demo_talk/);
    expect(await count(demo)).toEqual(ONE);
  });
});
