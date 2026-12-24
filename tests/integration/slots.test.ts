import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { businessInstant, businessNow, toDbTime } from "@/lib/business-date";
// eslint-disable-next-line no-restricted-imports -- closes the pool that withUserStore leaves open
import { getDb } from "@/server/db";
import { book, setStatus, type BookInput } from "@/server/schedule/book";
import {
  freeSlots,
  nextDaysWithSlots,
  openDays,
} from "@/server/schedule/slots";
import { createLocalAdminClient } from "../../prisma/local-admin";

const newStore = (name: string) => ({
  id: randomUUID(),
  userId: randomUUID(),
  name,
  ana: randomUUID(),
  bia: randomUUID(),
  procedure: randomUUID(),
  client: randomUUID(),
});
const storeA = newStore("Clinic A");
const storeB = newStore("Clinic B");
const { userId, procedure: procedureId, ana, bia } = storeA;
const ids = [storeA.id, storeB.id];
const where = { storeId: { in: ids } };

/** A Monday at 08:00, before the store opens. */
const NOW = businessInstant("2026-12-14", "08:00");
const MONDAY = "2026-12-14";
const TUESDAY = "2026-12-15";
const SUNDAY = "2026-12-20";
const CHRISTMAS = "2026-12-25";

let admin: PrismaClient;

beforeAll(async () => {
  admin = createLocalAdminClient();
  for (const store of [storeA, storeB]) {
    const storeId = store.id;
    await admin.store.create({
      data: {
        id: storeId,
        name: store.name,
        members: { create: { userId: store.userId } },
      },
    });
    await admin.storeWeekday.createMany({
      data: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        storeId,
        weekday,
        opensAt: weekday === 0 ? null : toDbTime("09:00"),
        closesAt: weekday === 0 ? null : toDbTime("19:00"),
      })),
    });
    await admin.professional.createMany({
      data: [
        { id: store.ana, storeId, name: "Ana Exemplo", roleLabel: "Exemplo" },
        { id: store.bia, storeId, name: "Bia Exemplo", roleLabel: "Exemplo" },
      ],
    });
    await admin.procedure.create({
      data: {
        id: store.procedure,
        storeId,
        name: "Limpeza de pele",
        durationMin: 60,
        priceCents: 18_000,
      },
    });
    await admin.procedureProfessional.createMany({
      data: [store.ana, store.bia].map((professionalId) => ({
        storeId,
        procedureId: store.procedure,
        professionalId,
      })),
    });
    await admin.client.create({
      data: {
        id: store.client,
        storeId,
        name: "Caio Exemplo",
        phone: "(11) 90000-0001",
      },
    });
  }
});

beforeEach(async () => {
  await admin.appointment.deleteMany({ where });
  await admin.professional.updateMany({ where, data: { active: true } });
  await admin.procedure.updateMany({
    where,
    data: { active: true, durationMin: 60 },
  });
  await admin.store.updateMany({
    where: { id: { in: ids } },
    data: { slotStepMin: 30 },
  });
});

afterAll(async () => {
  await admin.appointment.deleteMany({ where });
  await admin.client.deleteMany({ where });
  await admin.procedureProfessional.deleteMany({ where });
  await admin.procedure.deleteMany({ where });
  await admin.professional.deleteMany({ where });
  await admin.storeWeekday.deleteMany({ where });
  await admin.storeMember.deleteMany({ where });
  await admin.store.deleteMany({ where: { id: { in: ids } } });
  await Promise.all([admin.$disconnect(), getDb().$disconnect()]);
});

const at = (date: string, time: string) =>
  businessInstant(date, time).toISOString();

/** The free times of Ana. */
const times = async (date: string, now = NOW) =>
  (
    await freeSlots(userId, { procedureId, professionalId: ana, date }, now)
  ).map(({ startsAt }) => businessNow(new Date(startsAt)).time);

const bookAna = (
  date: string,
  time: string,
  change: Partial<BookInput> = {},
  now = NOW,
) =>
  book(
    userId,
    {
      clientId: storeA.client,
      procedureId,
      professionalId: ana,
      startsAt: at(date, time),
      source: "agent",
      ...change,
    },
    now,
  );

const booked = async (date: string, time: string) => {
  const result = await bookAna(date, time);
  if (!result.ok) throw new Error(result.error);
  return result.appointmentId;
};

describe("freeSlots", () => {
  it("offers every step that ends by the closing", async () => {
    const free = await times(TUESDAY);

    expect(free).toHaveLength(19);
    expect(free[0]).toBe("09:00");
    expect(free.at(-1)).toBe("18:00");
  });

  it("joins everyone who does the procedure", async () => {
    await booked(TUESDAY, "09:00");

    const slots = await freeSlots(userId, { procedureId, date: TUESDAY }, NOW);

    expect(slots.slice(0, 4)).toEqual([
      {
        startsAt: at(TUESDAY, "09:00"),
        professionalId: bia,
        professionalName: "Bia Exemplo",
      },
      {
        startsAt: at(TUESDAY, "09:30"),
        professionalId: bia,
        professionalName: "Bia Exemplo",
      },
      {
        startsAt: at(TUESDAY, "10:00"),
        professionalId: ana,
        professionalName: "Ana Exemplo",
      },
      {
        startsAt: at(TUESDAY, "10:00"),
        professionalId: bia,
        professionalName: "Bia Exemplo",
      },
    ]);
  });

  it("skips what crosses an appointment, and keeps what only touches it", async () => {
    await booked(TUESDAY, "11:00");

    const free = await times(TUESDAY);

    expect(free.slice(0, 5)).toEqual([
      "09:00",
      "09:30",
      "10:00",
      "12:00",
      "12:30",
    ]);
  });

  it.each([
    ["a day without hours", SUNDAY],
    ["a holiday", CHRISTMAS],
    ["a past day", "2026-12-12"],
  ])("offers nothing on %s", async (_case, date) => {
    expect(await times(date)).toEqual([]);
  });

  it("skips the times of today that passed", async () => {
    const free = await times(MONDAY, businessInstant(MONDAY, "16:30"));

    expect(free).toEqual(["17:00", "17:30", "18:00"]);
  });

  it("accepts a step longer than the procedure", async () => {
    await admin.store.update({
      where: { id: storeA.id },
      data: { slotStepMin: 60 },
    });
    await admin.procedure.update({
      where: { id: procedureId },
      data: { durationMin: 30 },
    });

    const free = await times(TUESDAY);

    expect(free).toHaveLength(10);
    expect(free.at(-1)).toBe("18:00");
  });

  it("leaves out an inactive professional", async () => {
    await admin.professional.update({
      where: { id: ana },
      data: { active: false },
    });

    const slots = await freeSlots(userId, { procedureId, date: TUESDAY }, NOW);

    expect(await times(TUESDAY)).toEqual([]);
    expect(new Set(slots.map((slot) => slot.professionalId))).toEqual(
      new Set([bia]),
    );
  });

  it("offers nothing for an inactive procedure or one of another store", async () => {
    const other = { procedureId: storeB.procedure, date: TUESDAY };
    expect(await freeSlots(userId, other, NOW)).toEqual([]);

    await admin.procedure.update({
      where: { id: procedureId },
      data: { active: false },
    });
    expect(await times(TUESDAY)).toEqual([]);
  });
});

describe("nextDaysWithSlots", () => {
  it("skips Sundays, holidays and full days", async () => {
    // Ana has the whole Saturday taken.
    await admin.appointment.create({
      data: {
        storeId: storeA.id,
        clientId: storeA.client,
        procedureId,
        professionalId: ana,
        startsAt: at("2026-12-26", "09:00"),
        endsAt: at("2026-12-26", "19:00"),
        source: "reception",
      },
    });
    const query = { procedureId, fromDate: "2026-12-24", maxDays: 6 };

    const ofAna = await nextDaysWithSlots(
      userId,
      { ...query, professionalId: ana },
      NOW,
    );
    const ofAnyone = await nextDaysWithSlots(userId, query, NOW);

    expect(ofAna.map(({ date }) => date)).toEqual([
      "2026-12-24",
      "2026-12-28",
      "2026-12-29",
    ]);
    expect(ofAna[0]?.slots).toHaveLength(19);
    expect(ofAnyone.map(({ date }) => date)).toContain("2026-12-26");
  });

  it("looks at 14 days unless told otherwise", async () => {
    const days = await nextDaysWithSlots(
      userId,
      { procedureId, fromDate: MONDAY },
      NOW,
    );

    // 14 days, without two Sundays and Christmas.
    expect(days).toHaveLength(11);
    expect(days.at(-1)?.date).toBe("2026-12-26");
  });
});

describe("openDays", () => {
  it("has only the days when the store opens", async () => {
    expect(await openDays(userId, "2026-12-24", 3)).toEqual([
      "2026-12-24",
      "2026-12-26",
      "2026-12-28",
    ]);
  });

  it("ends for a store that never opens", async () => {
    const closed = { where: { storeId: storeB.id } };
    await admin.storeWeekday.updateMany({
      ...closed,
      data: { opensAt: null, closesAt: null },
    });

    expect(await openDays(storeB.userId, MONDAY, 3)).toEqual([]);
  });
});

describe("book", () => {
  it("keeps the time as pending", async () => {
    const result = await bookAna(TUESDAY, "18:00");

    expect(result).toMatchObject({
      ok: true,
      startsAt: at(TUESDAY, "18:00"),
      endsAt: at(TUESDAY, "19:00"),
    });
    expect(await admin.appointment.findMany({ where })).toMatchObject([
      {
        storeId: storeA.id,
        clientId: storeA.client,
        procedureId,
        professionalId: ana,
        status: "pending",
        source: "agent",
      },
    ]);
  });

  it("lets only one of two simultaneous bookings win", async () => {
    const results = await Promise.all([
      bookAna(TUESDAY, "10:00"),
      bookAna(TUESDAY, "10:30"),
    ]);

    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results).toContainEqual({ ok: false, error: "SLOT_TAKEN" });
    expect(await admin.appointment.count({ where })).toBe(1);
  });

  it("lets two professionals work at the same time", async () => {
    await booked(TUESDAY, "10:00");

    expect(
      await bookAna(TUESDAY, "10:00", { professionalId: bia }),
    ).toMatchObject({ ok: true });
  });

  it.each([
    ["a day without hours", SUNDAY, "10:00", "CLOSED"],
    ["a holiday", CHRISTMAS, "10:00", "CLOSED"],
    ["a past day", "2026-12-12", "10:00", "PAST"],
    ["a passed time of today", MONDAY, "07:30", "PAST"],
    ["before the opening", TUESDAY, "08:30", "OUTSIDE_HOURS"],
    ["an end after the closing", TUESDAY, "18:30", "OUTSIDE_HOURS"],
    ["a time between the steps", TUESDAY, "10:10", "OUTSIDE_HOURS"],
  ])("refuses %s", async (_case, date, time, error) => {
    expect(await bookAna(date, time)).toEqual({ ok: false, error });
    expect(await admin.appointment.count({ where })).toBe(0);
  });

  it("refuses a time with seconds", async () => {
    const startsAt = "2026-12-15T10:00:30-03:00";

    expect(await bookAna(TUESDAY, "10:00", { startsAt })).toEqual({
      ok: false,
      error: "OUTSIDE_HOURS",
    });
  });

  it("refuses who does not do the procedure", async () => {
    const error = { ok: false, error: "NOT_QUALIFIED" };
    expect(
      await bookAna(TUESDAY, "10:00", { professionalId: storeB.ana }),
    ).toEqual(error);

    await admin.professional.update({
      where: { id: ana },
      data: { active: false },
    });
    expect(await bookAna(TUESDAY, "10:00")).toEqual(error);
  });

  it("never books for a client of another store", async () => {
    await expect(
      bookAna(TUESDAY, "10:00", { clientId: storeB.client }),
    ).rejects.toThrow();
    expect(await admin.appointment.count({ where })).toBe(0);
  });
});

describe("setStatus", () => {
  const OK = { ok: true };
  const NOT_ALLOWED = { ok: false, error: "NOT_ALLOWED" };
  const AFTER = businessInstant(TUESDAY, "10:00");

  it.each(["cancelled", "missed"] as const)(
    "frees the time when it becomes %s",
    async (status) => {
      const id = await booked(TUESDAY, "10:00");
      expect(await times(TUESDAY)).not.toContain("10:00");

      expect(await setStatus(userId, id, status, AFTER)).toEqual(OK);

      expect(await times(TUESDAY)).toContain("10:00");
      expect(await bookAna(TUESDAY, "10:00")).toMatchObject(OK);
    },
  );

  it("keeps the time when it is confirmed", async () => {
    const id = await booked(TUESDAY, "10:00");

    expect(await setStatus(userId, id, "confirmed")).toEqual(OK);

    expect(await times(TUESDAY)).not.toContain("10:00");
  });

  const all = ["pending", "confirmed", "cancelled", "missed"] as const;
  const allowed = [
    "pending>confirmed",
    "pending>cancelled",
    "pending>missed",
    "confirmed>cancelled",
    "confirmed>missed",
  ];
  it.each(all.flatMap((from) => all.map((to) => [from, to] as const)))(
    "follows the rules from %s to %s",
    async (from, to) => {
      const id = await booked(TUESDAY, "10:00");
      await admin.appointment.update({ where: { id }, data: { status: from } });
      const ok = allowed.includes(`${from}>${to}`);

      expect(await setStatus(userId, id, to, AFTER)).toEqual(
        ok ? OK : NOT_ALLOWED,
      );

      const { status } = await admin.appointment.findUniqueOrThrow({
        where: { id },
      });
      expect(status).toBe(ok ? to : from);
    },
  );

  it("does not become missed before it starts", async () => {
    const id = await booked(TUESDAY, "10:00");
    const before = new Date(AFTER.getTime() - 1);

    expect(await setStatus(userId, id, "missed", before)).toEqual(NOT_ALLOWED);
    expect(await setStatus(userId, id, "missed", AFTER)).toEqual(OK);
  });

  it("does not find an appointment of another store", async () => {
    const id = await booked(TUESDAY, "10:00");

    expect(await setStatus(storeB.userId, id, "cancelled")).toEqual({
      ok: false,
      error: "NOT_FOUND",
    });
  });
});
