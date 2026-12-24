import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { toDbTime } from "@/lib/business-date";
import type {
  ScheduleSettingsInput,
  WeekdaySchedule,
} from "@/lib/validation/schedule";
import {
  getScheduleSettings,
  updateScheduleSettings,
  type ScheduleSettings,
} from "@/server/schedule/settings";
// eslint-disable-next-line no-restricted-imports -- closes the pool that withUserStore leaves open
import { getDb } from "@/server/db";
import { StoreAccessError, withUserStore, type Tx } from "@/server/with-store";
import { createLocalAdminClient } from "../../prisma/local-admin";

const storeA = { id: randomUUID(), userId: randomUUID(), name: "Schedule A" };
const storeB = { id: randomUUID(), userId: randomUUID(), name: "Schedule B" };
const ids = [storeA.id, storeB.id];
const inStores = { storeId: { in: ids } };

// Monday, 2026-12-14, 10:00 in São Paulo.
const NOW = new Date("2026-12-14T13:00:00Z");

let admin: PrismaClient;

const clear = () => admin.storeWeekday.deleteMany({ where: inStores });

beforeAll(async () => {
  admin = createLocalAdminClient();
  for (const { id, userId, name } of [storeA, storeB]) {
    await admin.store.create({
      data: { id, name, members: { create: { userId } } },
    });
  }
});

beforeEach(async () => {
  await clear();
});

afterAll(async () => {
  await clear();
  await admin.storeMember.deleteMany({ where: inStores });
  await admin.store.deleteMany({ where: { id: { in: ids } } });
  await Promise.all([admin.$disconnect(), getDb().$disconnect()]);
});

const open = { opensAt: "09:00", closesAt: "18:00" };
const closed = { opensAt: null, closesAt: null };
const everyDay = (day: Omit<WeekdaySchedule, "weekday">): WeekdaySchedule[] =>
  [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ...day }));

async function save(
  change: Partial<ScheduleSettingsInput> = {},
  store = storeA,
): Promise<ScheduleSettings> {
  const current = await getScheduleSettings(store.userId);
  const result = await updateScheduleSettings(
    store.userId,
    { ...current, ...change },
    NOW,
  );
  if (!result.ok) throw new Error(`Refused: ${JSON.stringify(result)}`);
  return getScheduleSettings(store.userId);
}

const inStoreA = <T>(fn: (tx: Tx) => Promise<T>) =>
  withUserStore(storeA.userId, (tx) => fn(tx));

/** Everything stored for the test stores, to prove that nothing changed. */
const snapshot = async () => ({
  stores: await admin.store.findMany({
    where: { id: { in: ids } },
    orderBy: { id: "asc" },
  }),
  weekdays: await admin.storeWeekday.findMany({
    where: inStores,
    orderBy: [{ storeId: "asc" }, { weekday: "asc" }],
  }),
});

describe("getScheduleSettings", () => {
  it("starts with every day closed", async () => {
    expect(await getScheduleSettings(storeA.userId)).toEqual({
      weekdays: everyDay(closed),
      scheduleUpdatedAt: expect.any(String),
    });
  });

  it("refuses a user without a store", async () => {
    await expect(getScheduleSettings(randomUUID())).rejects.toBeInstanceOf(
      StoreAccessError,
    );
  });
});

describe("updateScheduleSettings", () => {
  it("saves the week, and keeps the version of the other settings", async () => {
    const before = await admin.store.findUniqueOrThrow({
      where: { id: storeA.id },
    });
    const weekdays = everyDay(open);
    weekdays[0] = { weekday: 0, ...closed };
    weekdays[6] = { weekday: 6, opensAt: "08:00", closesAt: "12:30" };

    const saved = await save({ weekdays });

    expect(saved).toEqual({ weekdays, scheduleUpdatedAt: expect.any(String) });
    expect(
      saved.scheduleUpdatedAt > before.scheduleUpdatedAt.toISOString(),
    ).toBe(true);
    expect(
      await admin.store.findUniqueOrThrow({ where: { id: storeA.id } }),
    ).toMatchObject({ updatedAt: before.updatedAt, name: before.name });
  });

  it("closes a day that was open", async () => {
    await save({ weekdays: everyDay(open) });

    expect((await save({ weekdays: everyDay(closed) })).weekdays).toEqual(
      everyDay(closed),
    );
  });

  it("always creates a later version, even with the clock behind", async () => {
    await admin.store.update({
      where: { id: storeA.id },
      data: { scheduleUpdatedAt: new Date(NOW.getTime() + 3_600_000) },
    });

    expect((await save()).scheduleUpdatedAt).toBe(
      new Date(NOW.getTime() + 3_600_001).toISOString(),
    );
  });

  it("refuses an old version without writing", async () => {
    const old = await getScheduleSettings(storeA.userId);
    await save({ weekdays: everyDay(open) });
    const before = await snapshot();

    expect(
      await updateScheduleSettings(
        storeA.userId,
        { ...old, weekdays: everyDay(closed) },
        NOW,
      ),
    ).toEqual({ ok: false, reason: "CONFLICT" });
    expect(await snapshot()).toEqual(before);
  });

  it("writes only one of two simultaneous saves", async () => {
    const current = await getScheduleSettings(storeA.userId);
    const results = await Promise.all(
      ["17:00", "18:00"].map((closesAt) =>
        updateScheduleSettings(
          storeA.userId,
          { ...current, weekdays: everyDay({ opensAt: "09:00", closesAt }) },
          NOW,
        ),
      ),
    );

    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results).toContainEqual({ ok: false, reason: "CONFLICT" });
  });

  it("says which fields are invalid, without writing", async () => {
    const current = await getScheduleSettings(storeA.userId);
    const weekdays = everyDay(open);
    weekdays[2] = { weekday: 2, opensAt: "18:00", closesAt: "09:00" };
    const before = await snapshot();

    expect(
      await updateScheduleSettings(
        storeA.userId,
        { ...current, weekdays },
        NOW,
      ),
    ).toEqual({
      ok: false,
      reason: "INVALID",
      issues: [
        {
          path: ["weekdays", 2, "closesAt"],
          message: "O fim precisa ser depois do início.",
        },
      ],
    });
    expect(await snapshot()).toEqual(before);
  });
});

describe("store isolation", () => {
  beforeEach(async () => {
    await save({ weekdays: everyDay(open) });
    await save({ weekdays: everyDay(open) }, storeB);
  });

  it("sees and changes nothing of the other store without any filter", async () => {
    const before = await snapshot();

    expect(
      await inStoreA(async (tx) => [
        await tx.storeWeekday.count(),
        await tx.store.count(),
      ]),
    ).toEqual([7, 1]);
    expect(
      await inStoreA(async (tx) => [
        await tx.storeWeekday.updateMany({
          where: { storeId: storeB.id },
          data: closed,
        }),
        await tx.store.updateMany({
          where: { id: storeB.id },
          data: { scheduleUpdatedAt: NOW },
        }),
      ]),
    ).toEqual([{ count: 0 }, { count: 0 }]);
    expect(await snapshot()).toEqual(before);
  });

  it("sees nothing without a context", async () => {
    expect(await getDb().storeWeekday.findMany()).toEqual([]);
  });

  it.each<[string, RegExp, (tx: Tx) => Promise<unknown>]>([
    [
      "create a weekday in the other store",
      /row-level security/,
      (tx) =>
        tx.storeWeekday.create({ data: { storeId: storeB.id, weekday: 1 } }),
    ],
    ["delete weekdays", /denied|negada/, (tx) => tx.storeWeekday.deleteMany()],
    [
      "move a weekday to another store",
      /denied|negada/,
      (tx) => tx.storeWeekday.updateMany({ data: { storeId: storeB.id } }),
    ],
  ])("cannot %s", async (_what, message, run) => {
    const before = await snapshot();

    await expect(inStoreA(run)).rejects.toThrow(message);
    expect(await snapshot()).toEqual(before);
  });
});

describe("constraints", () => {
  it.each([
    ["store_weekday_hours", { opensAt: toDbTime("09:00"), closesAt: null }],
    [
      "store_weekday_hours",
      { opensAt: toDbTime("09:00"), closesAt: toDbTime("09:00") },
    ],
    ["store_weekday_weekday_range", { weekday: 7 }],
  ])("%s rejects %j", async (constraint, data) => {
    await expect(
      admin.storeWeekday.create({
        data: { storeId: storeA.id, weekday: 1, ...data },
      }),
    ).rejects.toThrow(constraint);
  });
});
