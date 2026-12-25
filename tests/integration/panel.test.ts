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
import { businessInstant } from "@/lib/business-date";
import { sendReminder } from "@/server/agent/reminder";
import { runAgent } from "@/server/agent/run";
import { getClinicInfo, updatePrice } from "@/server/clinic/edit";
// eslint-disable-next-line no-restricted-imports -- closes the pool that withUserStore leaves open
import { getDb } from "@/server/db";
import { getClientView, sendAsClient } from "@/server/demo/client";
import { resetStore } from "@/server/demo/reset";
import {
  bookByReception,
  findFreeSlots,
  getDayAgenda,
  getNewBooking,
  markMissed,
  searchClients,
  undoBooking,
} from "@/server/panel/agenda";
import {
  countWaiting,
  getConversation,
  handBack,
  listConversations,
  sendAsReception,
  takeOver,
  undoHandBack,
} from "@/server/panel/conversations";
import { StoreAccessError, withUserStore } from "@/server/with-store";
import { createLocalAdminClient } from "../../prisma/local-admin";

const demo = { id: randomUUID(), userId: randomUUID() };
const other = { id: randomUUID(), userId: randomUUID() };
/** The same example, but in a store that is not a demo. */
const real = { id: randomUUID(), userId: randomUUID() };
const stores = [demo, other, real];
const ids = stores.map(({ id }) => id);
/** A Tuesday. */
const NOW = businessInstant("2026-12-22", "10:12");
const DAY = "2026-12-29";
const SECOND = 1000;
const HOUR = 3600 * SECOND;
const at = (ms: number) => new Date(NOW.getTime() + ms);
const ana = { id: demo.userId, name: "Ana" };

const OK = { ok: true };
const NOT_FOUND = { ok: false, error: "NOT_FOUND" };
const NOT_ALLOWED = { ok: false, error: "NOT_ALLOWED" };
const INVALID = { ok: false, error: "INVALID" };
const DISABLED = { ok: false, error: "DISABLED" };

let admin: PrismaClient;
const fetchMock = vi.fn<typeof fetch>();
const says = (text: string) =>
  Response.json({ content: [{ type: "text", text }], stop_reason: "end_turn" });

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

beforeAll(async () => {
  admin = createLocalAdminClient();
  for (const { id, userId } of stores) {
    await admin.store.create({
      data: { id, name: "Exemplo", members: { create: { userId } } },
    });
  }
});

beforeEach(async () => {
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("ANTHROPIC_API_KEY", "example-key");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => says("Olá!"));
  await admin.store.updateMany({
    where: { id: { in: ids } },
    data: { isDemo: true, agentAnswers: 0 },
  });
  for (const { userId } of stores) {
    expect(await resetStore(userId, NOW)).toEqual(OK);
  }
  await admin.store.update({
    where: { id: real.id },
    data: { isDemo: false },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

afterAll(async () => {
  await clear();
  await Promise.all([admin.$disconnect(), getDb().$disconnect()]);
});

type Store = typeof demo;
const clientOf = (name: string, { id: storeId } = demo) =>
  admin.client.findFirstOrThrow({ where: { storeId, name } });
const talkOf = (name: string, { id: storeId } = demo) =>
  admin.conversation.findFirstOrThrow({
    where: { storeId, client: { name } },
  });
const talk = (id: string) =>
  admin.conversation.findUniqueOrThrow({ where: { id } });
const linesOf = async (conversationId: string) =>
  (
    await admin.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: "asc" },
    })
  ).map(({ author, authorName, body }) => [author, authorName, body]);

async function offerOf({ id: storeId }: Store = demo) {
  const procedure = await admin.procedure.findFirstOrThrow({
    where: { storeId, name: "Drenagem" },
  });
  const professional = await admin.professional.findFirstOrThrow({
    where: { storeId, name: "Juliana" },
  });
  return { procedureId: procedure.id, professionalId: professional.id };
}

/** Books Drenagem at 10:00 of DAY for Beatriz. */
async function reserve(store: Store = demo, changes: object = {}) {
  return bookByReception(
    store.userId,
    {
      client: { id: (await clientOf("Beatriz Lima", store)).id },
      ...(await offerOf(store)),
      startsAt: businessInstant(DAY, "10:00").toISOString(),
      ...changes,
    },
    NOW,
  );
}
async function reserved(store: Store = demo) {
  const result = await reserve(store);
  if (!result.ok) throw new Error(result.error);
  return result.appointmentId;
}
const exists = async (id: string) =>
  (await admin.appointment.count({ where: { id } })) === 1;

describe("every function", () => {
  it("refuses a user without a store", async () => {
    const userId = randomUUID();
    const author = { id: userId, name: "Ana" };
    const id = randomUUID();
    const booking = {
      client: { id },
      procedureId: id,
      professionalId: id,
      startsAt: NOW.toISOString(),
    };
    const calls = [
      () => getDayAgenda(userId, DAY),
      () => listConversations(userId),
      () => getConversation(userId, id),
      () => getClientView(userId, id),
      () => sendAsClient(userId, null, "Oi"),
      () => sendAsClient(userId, id, "Oi"),
      () => takeOver(author, id),
      () => handBack(author, id),
      () => undoHandBack(author, id),
      () => sendAsReception(author, id, "Oi"),
      () => searchClients(userId, ""),
      () => findFreeSlots(userId, { procedureId: id, date: DAY }),
      () => bookByReception(userId, booking),
      () => undoBooking(userId, id),
      () => markMissed(userId, id),
      () => sendReminder(userId, id),
      () => getClinicInfo(userId),
      () => updatePrice(userId, id, "100"),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toThrow(StoreAccessError);
    }
  });

  it("finds nothing of another store, and changes nothing there", async () => {
    const { id: talkId } = await talkOf("Renata Costa", other);
    const { procedureId } = await offerOf(other);
    const appointmentId = await reserved(other);
    const rows = async () => {
      const own = {
        where: { storeId: other.id },
        orderBy: { id: "asc" as const },
      };
      return JSON.stringify([
        await admin.conversation.findMany(own),
        await admin.message.findMany(own),
        await admin.appointment.findMany(own),
        await admin.procedure.findMany(own),
      ]);
    };
    const before = await rows();

    const { userId } = demo;
    for (const result of [
      await getConversation(userId, talkId, NOW),
      await getClientView(userId, talkId, NOW),
      await sendAsClient(userId, talkId, "Oi", NOW),
      await takeOver(ana, talkId, NOW),
      await handBack(ana, talkId, NOW),
      await undoHandBack(ana, talkId, NOW),
      await sendAsReception(ana, talkId, "Oi", NOW),
      await undoBooking(userId, appointmentId),
      await markMissed(userId, appointmentId, NOW),
      await sendReminder(userId, appointmentId, NOW),
      await updatePrice(userId, procedureId, "1"),
      await reserve(demo, {
        client: { id: (await clientOf("Beatriz Lima", other)).id },
      }),
    ]) {
      expect(result).toEqual(NOT_FOUND);
    }
    expect(await reserve(demo, await offerOf(other))).toEqual({
      ok: false,
      error: "NOT_QUALIFIED",
    });
    expect(
      await findFreeSlots(userId, { procedureId, date: DAY }, NOW),
    ).toEqual({ ok: true, slots: [] });
    expect(await rows()).toBe(before);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([undefined, null, "", "1", {}, "' OR 1=1"])(
    "finds nothing with the id %j",
    async (id) => {
      const { userId } = demo;
      for (const result of [
        await getConversation(userId, id),
        await getClientView(userId, id),
        await takeOver(ana, id),
        await handBack(ana, id),
        await undoHandBack(ana, id),
        await sendAsReception(ana, id, "Oi"),
        await undoBooking(userId, id),
        await markMissed(userId, id),
        await updatePrice(userId, id, "100"),
      ]) {
        expect(result).toEqual(NOT_FOUND);
      }
    },
  );
});

describe("getDayAgenda", () => {
  const agendaOf = async (date: unknown, now = NOW) => {
    const result = await getDayAgenda(demo.userId, date, now);
    if (!result.ok) throw new Error(result.error);
    return result;
  };

  it("has every appointment of the day, by time", async () => {
    const { appointments, date, openDays } = await agendaOf("2026-12-22");
    expect(date).toBe("2026-12-22");
    expect(openDays).toEqual([
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      // Christmas is a holiday, and the 27th is a Sunday.
      "2026-12-26",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
    ]);
    expect(appointments.map(({ time }) => time)).toEqual([
      "09:00",
      "10:30",
      "11:00",
      "14:00",
      "15:00",
      "15:30",
      "16:30",
      "17:00",
    ]);
    expect(appointments[1]).toEqual({
      id: expect.any(String),
      startsAt: "2026-12-22T13:30:00.000Z",
      endsAt: "2026-12-22T14:20:00.000Z",
      time: "10:30",
      clientName: "Renata Costa",
      procedure: "Drenagem",
      professional: "Juliana",
      status: "pending",
      packageLabel: "sessão 4 de 10",
      reminderSentAt: "2026-12-21T21:00:00.000Z",
      source: "reception",
      isNew: false,
      conversationId: (await talkOf("Renata Costa")).id,
      handoffReason: "health",
    });
    // Without a package and without a conversation.
    expect(appointments[0]).toMatchObject({
      status: "missed",
      packageLabel: null,
      conversationId: null,
      handoffReason: null,
    });
  });

  it("marks only what the agent has just booked", async () => {
    const { id: clientId } = await clientOf("Beatriz Lima");
    const add = async (time: string, source: "agent" | "reception") => {
      const startsAt = businessInstant(DAY, time);
      const endsAt = new Date(startsAt.getTime() + 50 * 60 * SECOND);
      await admin.appointment.create({
        data: {
          storeId: demo.id,
          clientId,
          ...(await offerOf()),
          startsAt,
          endsAt,
          source,
          createdAt: NOW,
        },
      });
    };
    await add("10:00", "agent");
    await add("14:00", "reception");
    const isNew = async (ms: number) =>
      (await agendaOf(DAY, at(ms))).appointments
        .filter(({ clientName }) => clientName === "Beatriz Lima")
        .map((item) => item.isNew);
    expect(await isNew(29 * SECOND)).toEqual([true, false]);
    expect(await isNew(30 * SECOND)).toEqual([false, false]);
    expect(await getNewBooking(demo.userId, at(29 * SECOND))).toMatchObject({
      date: DAY,
      time: "10:00",
    });
    expect(await getNewBooking(demo.userId, at(30 * SECOND))).toBeNull();
    expect(await getNewBooking(real.userId, at(29 * SECOND))).toBeNull();
    // Who booked it stays.
    const { appointments } = await agendaOf(DAY, at(30 * SECOND));
    expect(
      appointments
        .filter(({ clientName }) => clientName === "Beatriz Lima")
        .map(({ source }) => source),
    ).toEqual(["agent", "reception"]);
  });

  it.each(["", "2026-02-30", "hoje", null, 5, "9999-12-31"])(
    "refuses the date %j",
    async (date) => {
      expect(await getDayAgenda(demo.userId, date, NOW)).toEqual(INVALID);
    },
  );
});

describe("searchClients", () => {
  const names = async (query: unknown) => {
    const result = await searchClients(demo.userId, query);
    return result.ok && result.clients.map(({ name }) => name);
  };

  it("finds by a part of the name or of the phone", async () => {
    expect(await names("  lim ")).toEqual(["Beatriz Lima"]);
    expect(await names("90000-0002")).toEqual(["Renata Costa"]);
    for (const any of ["%", "_", "\\"]) expect(await names(any)).toEqual([]);
    expect(await names("")).toHaveLength(10);
  });

  it("refuses what is not a short text", async () => {
    expect(await searchClients(demo.userId, "a".repeat(81))).toEqual(INVALID);
    expect(await searchClients(demo.userId, null)).toEqual(INVALID);
  });
});

describe("bookByReception", () => {
  it("books a time that findFreeSlots shows, as pending", async () => {
    const offer = await offerOf();
    const query = { ...offer, date: DAY };
    const free = async () => {
      const result = await findFreeSlots(demo.userId, query, NOW);
      return result.ok && result.slots.map(({ startsAt }) => startsAt);
    };
    const startsAt = businessInstant(DAY, "10:00").toISOString();
    expect(await free()).toContain(startsAt);

    const id = await reserved();
    expect(
      await admin.appointment.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({ source: "reception", status: "pending", ...offer });
    expect(await free()).not.toContain(startsAt);
  });

  it("saves a new client only together with the booking", async () => {
    const client = { name: "Pessoa Fictícia", phone: "(11) 90000-0098" };
    const count = () =>
      admin.client.count({ where: { storeId: demo.id, name: client.name } });
    await reserved();
    expect(await reserve(demo, { client })).toEqual({
      ok: false,
      error: "SLOT_TAKEN",
    });
    expect(await count()).toBe(0);

    const startsAt = businessInstant(DAY, "14:00").toISOString();
    expect(await reserve(demo, { client, startsAt })).toMatchObject(OK);
    expect(await count()).toBe(1);
  });

  it("gives the time to only one of two tabs", async () => {
    const results = await Promise.all([reserve(), reserve()]);
    expect(results.map(({ ok }) => ok).sort()).toEqual([false, true]);
  });

  it("refuses a value that is not valid", async () => {
    expect(await reserve(demo, { startsAt: "amanhã" })).toEqual(INVALID);
    expect(await bookByReception(demo.userId, null)).toEqual(INVALID);
    expect(await findFreeSlots(demo.userId, { date: DAY })).toEqual(INVALID);
  });
});

describe("undoBooking", () => {
  /** Straight to the database, without the checks of the code. */
  const erase = ({ userId }: Store, id: string) =>
    withUserStore(userId, (tx) => tx.appointment.deleteMany({ where: { id } }));
  const change = (id: string, data: object) =>
    admin.appointment.update({ where: { id }, data });
  const OLD = { createdAt: new Date(Date.now() - 11 * SECOND) };
  // Without an upper limit, it could be undone until that time.
  const FUTURE = { createdAt: new Date(Date.now() + 3600 * SECOND) };

  it.each([
    ["a demo store", demo],
    ["another store", real],
  ])("erases a new booking of the reception in %s", async (_, store) => {
    const id = await reserved(store);
    expect(await undoBooking(store.userId, id)).toEqual(OK);
    expect(await exists(id)).toBe(false);
    expect(await undoBooking(store.userId, id)).toEqual(NOT_FOUND);
  });

  // Not a demo: there, the reset needs a policy that erases everything.
  it.each([
    ["of the agent", { source: "agent" }],
    ["made more than 10 seconds ago", OLD],
    ["with a time in the future", FUTURE],
    ["already confirmed", { status: "confirmed" }],
    ["already cancelled", { status: "cancelled" }],
    ["with a reminder", { reminderSentAt: new Date() }],
  ])("keeps one %s, in the code and in the database", async (_, data) => {
    const id = await reserved(real);
    await change(id, data);

    expect(await undoBooking(real.userId, id)).toEqual(NOT_ALLOWED);
    expect(await erase(real, id)).toEqual({ count: 0 });
    expect(await exists(id)).toBe(true);
  });

  it("follows the same rule in a demo store", async () => {
    const id = await reserved();
    await change(id, { source: "agent" });
    expect(await undoBooking(demo.userId, id)).toEqual(NOT_ALLOWED);
    for (const time of [OLD, FUTURE]) {
      await change(id, { source: "reception", ...time });
      expect(await undoBooking(demo.userId, id)).toEqual(NOT_ALLOWED);
    }
    expect(await exists(id)).toBe(true);
  });

  it("keeps a booking that the client already knows about", async () => {
    const id = await reserved();
    expect(await sendReminder(demo.userId, id, NOW)).toEqual(OK);
    expect(await undoBooking(demo.userId, id)).toEqual(NOT_ALLOWED);
  });

  describe("with a new client", () => {
    const PHONE = "(11) 90000-0050";
    const book = async (store: Store) => {
      const client = { name: "Cliente Exemplo", phone: PHONE };
      const result = await reserve(store, { client });
      if (!result.ok) throw new Error(result.error);
      return result.appointmentId;
    };
    const saved = ({ id: storeId }: Store) =>
      admin.client.count({ where: { storeId, phone: PHONE } });
    /** Straight to the database, without the checks of the code. */
    const eraseClient = ({ userId }: Store, id: string) =>
      withUserStore(userId, (tx) => tx.client.deleteMany({ where: { id } }));

    it.each([
      ["a demo store", demo],
      ["another store", real],
    ])("erases the client too in %s", async (_, store) => {
      const id = await book(store);
      expect(await saved(store)).toBe(1);
      expect(await undoBooking(store.userId, id)).toEqual(OK);
      expect(await saved(store)).toBe(0);
    });

    it("keeps a client with a conversation or another appointment", async () => {
      const first = await book(real);
      const { id: clientId } = await clientOf("Cliente Exemplo", real);
      const startsAt = businessInstant(DAY, "15:00").toISOString();
      const second = await reserve(real, {
        client: { id: clientId },
        startsAt,
      });
      if (!second.ok) throw new Error(second.error);
      expect(await undoBooking(real.userId, first)).toEqual(OK);
      expect(await saved(real)).toBe(1);

      await admin.conversation.create({ data: { storeId: real.id, clientId } });
      expect(await undoBooking(real.userId, second.appointmentId)).toEqual(OK);
      expect(await saved(real)).toBe(1);
      await expect(eraseClient(real, clientId)).rejects.toThrow();
    });

    it.each([
      ["more than 10 seconds ago", OLD],
      ["with a time in the future", FUTURE],
    ])("keeps a client saved %s", async (_, data) => {
      const id = await book(real);
      const client = await clientOf("Cliente Exemplo", real);
      await admin.client.update({ where: { id: client.id }, data });
      expect(await undoBooking(real.userId, id)).toEqual(OK);
      expect(await eraseClient(real, client.id)).toEqual({ count: 0 });
      expect(await saved(real)).toBe(1);
    });

    it("never reaches the client of another store", async () => {
      const { id } = await admin.client.create({
        data: { storeId: real.id, name: "Cliente Exemplo", phone: PHONE },
      });
      expect(await eraseClient(demo, id)).toEqual({ count: 0 });
      expect(await saved(real)).toBe(1);
    });
  });

  it("never reaches another store in the database", async () => {
    const id = await reserved(real);
    expect(await erase(demo, id)).toEqual({ count: 0 });
    expect(await exists(id)).toBe(true);
  });
});

describe("markMissed and sendReminder", () => {
  it("only after the time, and only before it", async () => {
    const id = await reserved();
    const later = businessInstant(DAY, "10:01");
    expect(await markMissed(demo.userId, id, NOW)).toEqual(NOT_ALLOWED);
    expect(await sendReminder(demo.userId, id, NOW)).toEqual(OK);
    expect(await markMissed(demo.userId, id, later)).toEqual(OK);
    expect(await sendReminder(demo.userId, id, later)).toEqual({
      ok: false,
      error: "NOT_PENDING",
    });
  });
});

describe("the conversations", () => {
  it("come with what needs the reception first", async () => {
    // The newest of all, but with the agent.
    const sent = await sendAsClient(demo.userId, null, "Oi", NOW);
    expect(sent).toMatchObject({ ok: true, reply: "Olá!" });

    const list = await listConversations(demo.userId, NOW);
    expect(list.map(({ clientName, state }) => [clientName, state])).toEqual([
      ["Renata Costa", "needs_reception"],
      ["Paula Ribeiro", "needs_reception"],
      ["Cliente da demo", "agent"],
      ["Larissa Melo", "agent"],
    ]);
    expect(list[0]).toEqual({
      id: (await talkOf("Renata Costa")).id,
      clientName: "Renata Costa",
      state: "needs_reception",
      handoffReason: "health",
      // Not the answer of the agent, which only says that it called.
      lastMessage: {
        author: "client",
        body: "Posso fazer a drenagem estando grávida de 3 meses?",
      },
      lastMessageAt: at(-4 * 60 * SECOND).toISOString(),
      agentBusy: false,
    });
  });

  it("count only what waits for the reception, in the own store", async () => {
    expect(await countWaiting(demo.userId)).toBe(2);
    await takeOver(ana, (await talkOf("Renata Costa")).id, NOW);
    expect(await countWaiting(demo.userId)).toBe(1);
    // The other store has the same example, and nobody touched it.
    expect(await countWaiting(real.userId)).toBe(2);
  });

  it("say which prices come from the table, while they are in it", async () => {
    const { id } = await talkOf("Renata Costa");
    const fromTable = async () => {
      const result = await getConversation(demo.userId, id, NOW);
      return (
        result.ok &&
        result.conversation.messages.map((message) => message.isFromPriceTable)
      );
    };
    expect(await fromTable()).toEqual([false, true, false, false]);
    await admin.procedure.updateMany({
      where: { storeId: demo.id, name: "Drenagem" },
      data: { priceCents: 15_500 },
    });
    expect(await fromTable()).toEqual([false, false, false, false]);
  });

  it("show when the agent is writing", async () => {
    let during: boolean[] = [];
    fetchMock.mockImplementationOnce(async () => {
      const list = await listConversations(demo.userId, NOW);
      const { id } = list.find((item) => item.agentBusy)!;
      const view = await getClientView(demo.userId, id, NOW);
      const detail = await getConversation(demo.userId, id, NOW);
      during = [
        view.ok && view.view.agentBusy,
        detail.ok && detail.conversation.agentBusy,
      ];
      return says("Olá!");
    });
    await sendAsClient(demo.userId, null, "Oi", NOW);
    expect(during).toEqual([true, true]);
    const list = await listConversations(demo.userId, NOW);
    expect(list.some(({ agentBusy }) => agentBusy)).toBe(false);
  });

  it("have the messages and the next appointment", async () => {
    const { id } = await talkOf("Renata Costa");
    const result = await getConversation(demo.userId, id, NOW);
    expect(result).toMatchObject({
      ok: true,
      conversation: {
        clientName: "Renata Costa",
        nextAppointment: {
          procedure: "Drenagem",
          date: "2026-12-22",
          time: "10:30",
          status: "pending",
        },
      },
    });
    expect(result.ok && result.conversation.messages).toHaveLength(4);
  });
});

describe("the reception in a conversation", () => {
  it("takes it, answers and gives it back", async () => {
    const { id } = await talkOf("Renata Costa");
    expect(await sendAsReception(ana, id, "Oi", NOW)).toEqual(NOT_ALLOWED);
    expect(await handBack(ana, id, NOW)).toEqual(NOT_ALLOWED);

    expect(await takeOver(ana, id, at(1))).toEqual(OK);
    expect(await talk(id)).toMatchObject({
      state: "with_reception",
      handoffReason: null,
    });
    const body = "Bom dia!\nPode sim.";
    expect(await sendAsReception(ana, id, ` ${body} `, at(2))).toEqual(OK);
    expect(await handBack(ana, id, at(3))).toEqual(OK);
    expect((await talk(id)).state).toBe("agent");
    expect((await linesOf(id)).slice(-3)).toEqual([
      ["system", null, "Ana assumiu às 10:12"],
      ["reception", "Ana", body],
      ["system", null, "Ana devolveu ao agente às 10:12"],
    ]);
  });

  it("writes one event for two tabs", async () => {
    const { id } = await talkOf("Larissa Melo");
    expect(
      await Promise.all([takeOver(ana, id, NOW), takeOver(ana, id, NOW)]),
    ).toEqual([OK, OK]);
    expect(await handBack(ana, id, NOW)).toEqual(OK);
    expect(await handBack(ana, id, NOW)).toEqual(OK);
    const events = (await linesOf(id)).filter(([who]) => who === "system");
    expect(events).toHaveLength(2);
  });

  it("can take it back in the first 10 seconds", async () => {
    const { id } = await talkOf("Larissa Melo");
    // Never handed back.
    expect(await undoHandBack(ana, id, NOW)).toEqual(NOT_ALLOWED);
    await takeOver(ana, id, NOW);
    await handBack(ana, id, NOW);
    expect(await undoHandBack(ana, id, at(10 * SECOND))).toEqual(NOT_ALLOWED);
    expect(await undoHandBack(ana, id, at(10 * SECOND - 1))).toEqual(OK);
    expect((await talk(id)).state).toBe("with_reception");
    // Only once for each time.
    expect(await undoHandBack(ana, id, at(10 * SECOND - 1))).toEqual(
      NOT_ALLOWED,
    );
  });

  it.each([" \n ", "", "a".repeat(1001), null])(
    "does not send %j",
    async (body) => {
      const { id } = await talkOf("Larissa Melo");
      await takeOver(ana, id, NOW);
      const before = await linesOf(id);
      expect(await sendAsReception(ana, id, body, NOW)).toEqual(INVALID);
      expect(await linesOf(id)).toEqual(before);
    },
  );

  it.each(["take", "take and give back", "take, give back and undo"])(
    "never gets an answer that the agent was writing: %s",
    async (steps) => {
      const { id } = await talkOf("Larissa Melo");
      fetchMock.mockImplementationOnce(async () => {
        await takeOver(ana, id, NOW);
        if (steps !== "take") await handBack(ana, id, NOW);
        if (steps.endsWith("undo")) await undoHandBack(ana, id, NOW);
        return says("Atrasada");
      });
      expect(await sendAsClient(demo.userId, id, "Oi", NOW)).toMatchObject({
        ok: true,
        reply: "",
      });
      expect(JSON.stringify(await linesOf(id))).not.toContain("Atrasada");
    },
  );
});

describe("the simulated client", () => {
  it("has a fictitious name and phone, and never the name of the reception", async () => {
    const sent = await sendAsClient(demo.userId, null, " Oi ", NOW);
    if (!sent.ok) throw new Error(sent.error);
    const id = sent.conversationId;
    expect(await clientOf("Cliente da demo")).toMatchObject({
      phone: "(11) 90000-0011",
    });
    await takeOver(ana, id, at(1));
    await sendAsReception(ana, id, "Bom dia!", at(2));

    const view = await getClientView(demo.userId, id, NOW);
    expect(view).toMatchObject({
      ok: true,
      view: {
        messages: [
          { from: "client", body: "Oi" },
          { from: "business", body: "Olá!" },
          { from: "business", body: "Bom dia!" },
        ],
        agentBusy: false,
      },
    });
    expect(JSON.stringify(view)).not.toContain("Ana");
    expect(JSON.stringify(view)).not.toMatch(/author|reception/);

    const next = await sendAsClient(demo.userId, null, "Oi", NOW);
    expect(next).toMatchObject(OK);
    expect(await clientOf("Cliente da demo 2")).toMatchObject({
      phone: "(11) 90000-0012",
    });
  });

  it("gets another name in each of two tabs", async () => {
    await Promise.all(
      ["Oi", "Olá"].map((text) => sendAsClient(demo.userId, null, text, NOW)),
    );
    await clientOf("Cliente da demo");
    await clientOf("Cliente da demo 2");
  });

  it("takes the first free number", async () => {
    const phone = "(11) 90000-0012";
    const data = { storeId: demo.id, name: "Cliente da demo 2", phone };
    await admin.client.create({ data });
    await sendAsClient(demo.userId, null, "Oi", NOW);
    await sendAsClient(demo.userId, null, "Oi", NOW);
    await clientOf("Cliente da demo");
    expect(await clientOf("Cliente da demo 3")).toMatchObject({
      phone: "(11) 90000-0013",
    });
  });

  it("stops at 30 until the next reset", async () => {
    await admin.client.createMany({
      data: Array.from({ length: 30 }, (_, index) => ({
        storeId: demo.id,
        name: index === 0 ? "Cliente da demo" : `Cliente da demo ${index + 1}`,
        phone: "(11) 90000-0011",
      })),
    });
    expect(await sendAsClient(demo.userId, null, "Oi", NOW)).toEqual({
      ok: false,
      error: "LIMIT",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    await resetStore(demo.userId, NOW);
    expect(await sendAsClient(demo.userId, null, "Oi", NOW)).toMatchObject(OK);
  });

  it.each(["", "  \n ", "a".repeat(501), null, 7])(
    "creates nothing for %j",
    async (text) => {
      expect(await sendAsClient(demo.userId, null, text, NOW)).toEqual(INVALID);
      const where = { storeId: demo.id };
      expect(await admin.client.count({ where })).toBe(10);
    },
  );

  it("exists only in a demo store with DEMO_MODE", async () => {
    const check = async ({ userId, ...store }: Store) => {
      const { id } = await talkOf("Larissa Melo", { ...store, userId });
      expect(await sendAsClient(userId, null, "Oi", NOW)).toEqual(DISABLED);
      expect(await sendAsClient(userId, id, "Oi", NOW)).toEqual(DISABLED);
      expect(await getClientView(userId, id, NOW)).toEqual(DISABLED);
    };
    await check(real);
    vi.stubEnv("DEMO_MODE", "false");
    await check(demo);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("the messages of the demo", () => {
  const old = at(24 * HOUR + SECOND);
  const count = ({ id: storeId }: Store) =>
    Promise.all([
      admin.message.count({ where: { storeId } }),
      admin.conversation.count({ where: { storeId } }),
    ]);

  it.each([
    ["getDayAgenda", () => getDayAgenda(demo.userId, DAY, old)],
    ["listConversations", () => listConversations(demo.userId, old)],
    ["countWaiting", () => countWaiting(demo.userId)],
    ["getConversation", () => getConversation(demo.userId, randomUUID(), old)],
    ["getClientView", () => getClientView(demo.userId, randomUUID(), old)],
    ["searchClients", () => searchClients(demo.userId, "")],
  ])("are not erased by %s", async (_, read) => {
    // Old also for the clock of the database, whatever the day of the test.
    const createdAt = new Date("2026-01-05T12:00:00Z");
    const where = { storeId: demo.id };
    await admin.message.updateMany({ where, data: { createdAt } });
    await read();
    expect(await count(demo)).toEqual([10, 3]);
  });

  it("are erased after 24 hours when a client writes", async () => {
    await sendAsClient(demo.userId, null, "Oi", at(22 * HOUR));
    expect(await count(demo)).toEqual([12, 4]);

    // Only the talk of two hours ago stays, with the new one.
    await sendAsClient(demo.userId, null, "Oi", old);
    expect(await count(demo)).toEqual([4, 2]);
    expect(await count(other)).toEqual([10, 3]);
  });

  it("are erased when a client writes in an old conversation, which stays", async () => {
    const { id } = await talkOf("Larissa Melo");
    expect(await sendAsClient(demo.userId, id, "Oi", old)).toMatchObject({
      ...OK,
      conversationId: id,
    });
    expect(await count(demo)).toEqual([2, 1]);
    expect((await linesOf(id))[0]).toEqual(["client", null, "Oi"]);
  });

  it("stay forever in a store that is not a demo", async () => {
    const { id } = await talkOf("Larissa Melo", real);
    const later = at(1000 * HOUR);
    expect(await runAgent(real.userId, id, "Oi", later)).toMatchObject(OK);
    expect(await count(real)).toEqual([12, 3]);
  });

  it("leave room for new clients after 24 hours", async () => {
    await admin.client.createMany({
      data: Array.from({ length: 30 }, (_, index) => ({
        storeId: demo.id,
        name: index === 0 ? "Cliente da demo" : `Cliente da demo ${index + 1}`,
        phone: "(11) 90000-0011",
        createdAt: NOW,
      })),
    });
    // Nothing else is old, so only the clients ask for the cleanup.
    await admin.message.deleteMany({ where: { storeId: demo.id } });
    expect(await sendAsClient(demo.userId, null, "Oi", old)).toMatchObject(OK);
    const name = { startsWith: "Cliente da demo" };
    const where = { storeId: demo.id, name };
    expect(await admin.client.count({ where })).toBe(1);
  });

  it("do not give more answers of the agent after a reset", async () => {
    await sendAsClient(demo.userId, null, "Oi", NOW);
    await resetStore(demo.userId, NOW);
    const { agentAnswers } = await admin.store.findUniqueOrThrow({
      where: { id: demo.id },
    });
    expect(agentAnswers).toBe(1);
  });
});

describe("the clinic", () => {
  it("has everything that the screen shows", async () => {
    const info = await getClinicInfo(demo.userId);
    expect(info).toMatchObject({
      clinic: { name: "Estúdio Exemplo", addressLine: "Rua Exemplo, 123" },
      hours: { weekdays: { length: 7 } },
      procedures: { length: 8 },
      professionals: { length: 2 },
      packages: { length: 3 },
    });
  });

  it("changes only the price, and the agent already uses it", async () => {
    const { procedureId: id } = await offerOf();
    const before = await admin.procedure.findUniqueOrThrow({ where: { id } });
    expect(await updatePrice(demo.userId, id, "R$ 175,50")).toEqual({
      ok: true,
      priceCents: 17_550,
    });
    expect(await admin.procedure.findUniqueOrThrow({ where: { id } })).toEqual({
      ...before,
      priceCents: 17_550,
    });

    fetchMock.mockImplementationOnce(async () =>
      Response.json({
        content: [
          { type: "tool_use", id: "t", name: "procedimentos", input: {} },
        ],
        stop_reason: "tool_use",
      }),
    );
    await sendAsClient(demo.userId, null, "Quanto custa a drenagem?", NOW);
    expect(String(fetchMock.mock.calls.at(-1)![1]?.body)).toContain(
      "R$ 175,50",
    );
  });

  it.each(["0", "", "grátis", "100000,01", 150])(
    "refuses the price %j",
    async (price) => {
      const { procedureId } = await offerOf();
      expect(await updatePrice(demo.userId, procedureId, price)).toEqual(
        INVALID,
      );
    },
  );

  it("does not change a procedure that is not active", async () => {
    const { procedureId: id } = await offerOf();
    await admin.procedure.update({ where: { id }, data: { active: false } });
    expect(await updatePrice(demo.userId, id, "100")).toEqual(NOT_FOUND);
  });
});
