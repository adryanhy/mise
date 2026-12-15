import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { OrderStatus, PrismaClient } from "@/generated/prisma/client";
import { toDbDate, toDbTime } from "@/lib/business-date";
import type {
  OverLimitDate,
  ScheduleSettingsInput,
  WeekdaySchedule,
} from "@/lib/validation/schedule";
import {
  checkSlot,
  findNextDate,
  previewModeChange,
  SlotItemError,
  type SlotItem,
} from "@/server/schedule/availability";
import {
  getScheduleSettings,
  listOverLimitDates,
  removeCapacityException,
  setCapacityException,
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
const MONDAY = "2026-12-14";
const TUESDAY = "2026-12-15";
const WEDNESDAY = "2026-12-16";

let admin: PrismaClient;

async function clear() {
  await admin.orderItem.deleteMany({ where: inStores });
  await admin.order.deleteMany({ where: inStores });
  await admin.capacityException.deleteMany({ where: inStores });
  await admin.storeWeekday.deleteMany({ where: inStores });
  await admin.productVariant.deleteMany({ where: inStores });
  await admin.product.deleteMany({ where: inStores });
}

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
  await admin.store.updateMany({
    where: { id: { in: ids } },
    data: { capacityMode: "orders" },
  });
});

afterAll(async () => {
  await clear();
  await admin.storeMember.deleteMany({ where: inStores });
  await admin.store.deleteMany({ where: { id: { in: ids } } });
  await Promise.all([admin.$disconnect(), getDb().$disconnect()]);
});

const open = { capacity: 10, opensAt: "09:00", closesAt: "18:00" };
const closed = { capacity: null, opensAt: null, closesAt: null };
const everyDay = (day: Omit<WeekdaySchedule, "weekday">): WeekdaySchedule[] =>
  [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ...day }));

async function settings(store = storeA) {
  return getScheduleSettings(store.userId, NOW);
}

async function save(
  change: Partial<ScheduleSettingsInput> = {},
  store = storeA,
): Promise<ScheduleSettings> {
  const current = await settings(store);
  const result = await updateScheduleSettings(
    store.userId,
    {
      capacityMode: current.capacityMode,
      weekdays: current.weekdays,
      scheduleUpdatedAt: current.scheduleUpdatedAt,
      ...change,
    },
    NOW,
  );
  if (!result.ok) throw new Error(`Refused: ${JSON.stringify(result)}`);
  return settings(store);
}

/** A product with one variant, written as the administrator. */
async function variant(
  { leadDays = 0, agendaWeight = 1, name = "Bolo" } = {},
  store = storeA,
) {
  const product = await admin.product.create({
    data: {
      storeId: store.id,
      name: `${name} ${randomUUID()}`.slice(0, 80),
      leadDays,
      allowsDelivery: false,
      agendaWeight,
      variants: { create: { priceCents: 5000 } },
    },
    select: { id: true, variants: { select: { id: true } } },
  });
  return { productId: product.id, variantId: product.variants[0]!.id };
}

/** An order as the reservation will write it, with copies of weight and price. */
async function order(
  date: string,
  items: { variantId: string; quantity: number; agendaWeight: number }[],
  { status = "confirmed" as OrderStatus, store = storeA } = {},
) {
  const created = await admin.order.create({
    data: {
      storeId: store.id,
      status,
      fulfillmentDate: toDbDate(date),
      fulfillmentTime: toDbTime("10:00"),
      fulfillmentType: "pickup",
      deliveryFeeCents: 0,
      totalCents: 5000,
      depositCents: 2500,
      acceptanceKey: randomUUID(),
    },
  });
  await admin.orderItem.createMany({
    data: items.map(({ variantId, quantity, agendaWeight }) => ({
      storeId: store.id,
      orderId: created.id,
      variantId,
      quantity,
      agendaWeight,
      productName: "Bolo",
      unitPriceCents: 5000,
    })),
  });
  return created;
}

const inStore = <T>(fn: (tx: Tx) => Promise<T>, store = storeA) =>
  withUserStore(store.userId, (tx) => fn(tx));

const check = (
  items: SlotItem[],
  date: string,
  time?: string,
  store = storeA,
) => inStore((tx) => checkSlot(tx, items, date, time, NOW), store);

const next = (items: SlotItem[], from = MONDAY, store = storeA) =>
  inStore((tx) => findNextDate(tx, items, from, NOW), store);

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
  exceptions: await admin.capacityException.findMany({
    where: inStores,
    orderBy: [{ storeId: "asc" }, { date: "asc" }],
  }),
  orders: await admin.order.findMany({
    where: inStores,
    include: { items: { orderBy: { id: "asc" } } },
    orderBy: { id: "asc" },
  }),
});

describe("getScheduleSettings", () => {
  it("starts in the orders mode, with every day closed", async () => {
    expect(await settings()).toEqual({
      capacityMode: "orders",
      weekdays: everyDay(closed),
      exceptions: [],
      scheduleUpdatedAt: expect.any(String),
    });
  });

  it("refuses a user without a store", async () => {
    await expect(getScheduleSettings(randomUUID())).rejects.toBeInstanceOf(
      StoreAccessError,
    );
  });
});

describe("listOverLimitDates", () => {
  it("lists the dates from today on above the limit, in the current mode", async () => {
    await save({ weekdays: everyDay({ ...open, capacity: 1 }) });
    const { variantId } = await variant();
    const heavy = [{ variantId, quantity: 2, agendaWeight: 3 }];
    // Yesterday, today at the limit, Tuesday above it, Wednesday cancelled.
    await order("2026-12-13", heavy);
    await order("2026-12-13", heavy);
    await order(MONDAY, heavy);
    await order(TUESDAY, heavy);
    await order(TUESDAY, heavy);
    await order(WEDNESDAY, heavy);
    await order(WEDNESDAY, heavy, { status: "cancelled" });
    const foreign = await variant({}, storeB);
    for (let i = 0; i < 3; i += 1) {
      await order(
        TUESDAY,
        [{ variantId: foreign.variantId, quantity: 1, agendaWeight: 1 }],
        { store: storeB },
      );
    }

    expect(await listOverLimitDates(storeA.userId, NOW)).toEqual([
      { date: TUESDAY, used: 2, capacity: 1 },
    ]);

    await save({
      capacityMode: "units",
      confirmedOverLimit: [
        { date: MONDAY, used: 6, capacity: 1 },
        { date: TUESDAY, used: 12, capacity: 1 },
        { date: WEDNESDAY, used: 6, capacity: 1 },
      ],
    });
    await setCapacityException(
      storeA.userId,
      { date: WEDNESDAY, capacity: 6 },
      NOW,
    );
    expect(await listOverLimitDates(storeA.userId, NOW)).toEqual([
      { date: MONDAY, used: 6, capacity: 1 },
      { date: TUESDAY, used: 12, capacity: 1 },
    ]);
  });

  it("counts a closed date with orders as above the limit", async () => {
    const { variantId } = await variant();
    await order(TUESDAY, [{ variantId, quantity: 1, agendaWeight: 1 }]);

    expect(await listOverLimitDates(storeA.userId, NOW)).toEqual([
      { date: TUESDAY, used: 1, capacity: 0 },
    ]);
  });

  it("refuses a user without a store", async () => {
    await expect(listOverLimitDates(randomUUID())).rejects.toBeInstanceOf(
      StoreAccessError,
    );
  });
});

describe("updateScheduleSettings", () => {
  it("saves the mode and the week, and keeps the version of the other settings", async () => {
    const before = await admin.store.findUniqueOrThrow({
      where: { id: storeA.id },
    });
    const weekdays = everyDay(open);
    weekdays[0] = { weekday: 0, ...closed };
    weekdays[6] = {
      weekday: 6,
      capacity: 0,
      opensAt: "08:00",
      closesAt: "12:30",
    };

    const saved = await save({ capacityMode: "units", weekdays });

    expect(saved).toEqual({
      capacityMode: "units",
      weekdays,
      exceptions: [],
      scheduleUpdatedAt: expect.any(String),
    });
    expect(
      saved.scheduleUpdatedAt > before.scheduleUpdatedAt.toISOString(),
    ).toBe(true);
    expect(
      await admin.store.findUniqueOrThrow({ where: { id: storeA.id } }),
    ).toMatchObject({ updatedAt: before.updatedAt, name: before.name });
  });

  it("always creates a later version, even with the clock behind", async () => {
    const first = await save({ weekdays: everyDay(open) });
    const second = await save();

    expect(new Date(second.scheduleUpdatedAt).getTime()).toBe(
      new Date(first.scheduleUpdatedAt).getTime() + 1,
    );
  });

  it("refuses an old version without writing", async () => {
    const old = await settings();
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
    const current = await settings();
    const results = await Promise.all(
      [3, 4].map((capacity) =>
        updateScheduleSettings(
          storeA.userId,
          { ...current, weekdays: everyDay({ ...open, capacity }) },
          NOW,
        ),
      ),
    );

    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results).toContainEqual({ ok: false, reason: "CONFLICT" });
  });

  it("says which fields are invalid, without writing", async () => {
    const current = await settings();
    const weekdays = everyDay(open);
    weekdays[2] = {
      weekday: 2,
      capacity: 5,
      opensAt: "18:00",
      closesAt: "09:00",
    };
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

  it("asks to confirm a change of mode that leaves dates above the limit", async () => {
    await save({ weekdays: everyDay({ ...open, capacity: 4 }) });
    const { variantId } = await variant({ agendaWeight: 3 });
    await order(TUESDAY, [{ variantId, quantity: 2, agendaWeight: 3 }]);
    await order(MONDAY, [{ variantId, quantity: 1, agendaWeight: 3 }]);
    // Past dates do not count.
    await order("2026-12-13", [{ variantId, quantity: 9, agendaWeight: 3 }]);
    const current = await settings();
    const overLimit = [{ date: TUESDAY, used: 6, capacity: 4 }];
    const before = await snapshot();

    expect(await inStore((tx) => previewModeChange(tx, "units", NOW))).toEqual(
      overLimit,
    );
    for (const confirmedOverLimit of [
      undefined,
      [],
      [{ date: TUESDAY, used: 3, capacity: 4 }],
    ]) {
      expect(
        await updateScheduleSettings(
          storeA.userId,
          { ...current, capacityMode: "units", confirmedOverLimit },
          NOW,
        ),
      ).toEqual({ ok: false, reason: "CONFIRM_MODE_CHANGE", overLimit });
    }
    expect(await snapshot()).toEqual(before);

    const result = await updateScheduleSettings(
      storeA.userId,
      { ...current, capacityMode: "units", confirmedOverLimit: overLimit },
      NOW,
    );
    expect(result).toMatchObject({ ok: true });
    // The orders stay as they were.
    expect((await snapshot()).orders).toEqual(before.orders);
  });

  it("refuses a confirmation with more than 1000 dates, without writing", async () => {
    const current = await settings();
    const confirmedOverLimit = Array.from({ length: 1001 }, () => ({
      date: TUESDAY,
      used: 2,
      capacity: 1,
    }));
    const before = await snapshot();

    expect(
      await updateScheduleSettings(
        storeA.userId,
        { ...current, capacityMode: "units", confirmedOverLimit },
        NOW,
      ),
    ).toMatchObject({
      ok: false,
      reason: "INVALID",
      issues: [expect.objectContaining({ path: ["confirmedOverLimit"] })],
    });
    expect(await snapshot()).toEqual(before);
  });

  it("changes the mode without a confirmation when no date is above the limit", async () => {
    await save({ weekdays: everyDay(open) });

    expect((await save({ capacityMode: "units" })).capacityMode).toBe("units");
  });

  describe("when the mode and the limits change together", () => {
    /** Tuesday takes 10 units, or 1 order, with a limit of `capacity`. */
    async function tenUnits(capacity: number) {
      await save({ weekdays: everyDay({ ...open, capacity }) });
      const { variantId } = await variant();
      await order(TUESDAY, [{ variantId, quantity: 10, agendaWeight: 1 }]);
      return settings();
    }
    const change = (
      current: ScheduleSettings,
      weekdays: WeekdaySchedule[],
      confirmedOverLimit?: OverLimitDate[],
    ) =>
      updateScheduleSettings(
        storeA.userId,
        { ...current, capacityMode: "units", weekdays, confirmedOverLimit },
        NOW,
      );
    const limit = (capacity: number) => everyDay({ ...open, capacity });

    it("does not ask when the new limit holds every date", async () => {
      const current = await tenUnits(3);

      expect(await change(current, limit(30))).toMatchObject({ ok: true });
      expect(await settings()).toMatchObject({
        capacityMode: "units",
        weekdays: limit(30),
      });
    });

    it("asks with the new limit when it is lower, without writing", async () => {
      const current = await tenUnits(30);
      const before = await snapshot();

      expect(await change(current, limit(4))).toEqual({
        ok: false,
        reason: "CONFIRM_MODE_CHANGE",
        overLimit: [{ date: TUESDAY, used: 10, capacity: 4 }],
      });
      expect(await snapshot()).toEqual(before);
      expect(await settings()).toEqual(current);
    });

    it("shows limit 0 for a day with orders that becomes closed", async () => {
      const current = await tenUnits(30);

      for (const day of [closed, { ...open, capacity: 0 }]) {
        const weekdays = limit(30).map((other) =>
          other.weekday === 2 ? { weekday: 2, ...day } : other,
        );
        expect(await change(current, weekdays)).toEqual({
          ok: false,
          reason: "CONFIRM_MODE_CHANGE",
          overLimit: [{ date: TUESDAY, used: 10, capacity: 0 }],
        });
      }
      expect(await settings()).toEqual(current);
    });

    it("asks again when a limit changes after the confirmed list", async () => {
      const current = await tenUnits(30);
      const confirmed = [{ date: TUESDAY, used: 10, capacity: 4 }];
      const overLimit = [{ date: TUESDAY, used: 10, capacity: 5 }];

      expect(await change(current, limit(5), confirmed)).toEqual({
        ok: false,
        reason: "CONFIRM_MODE_CHANGE",
        overLimit,
      });
      expect(await settings()).toEqual(current);
      expect(await change(current, limit(5), overLimit)).toMatchObject({
        ok: true,
      });
    });

    it("saves when the new limits leave nothing of the confirmed list", async () => {
      const current = await tenUnits(30);
      const confirmed = [{ date: TUESDAY, used: 10, capacity: 4 }];

      expect(await change(current, limit(10), confirmed)).toMatchObject({
        ok: true,
      });
    });

    it("keeps the saved exceptions above the new week", async () => {
      const current = await tenUnits(30);
      await setCapacityException(
        storeA.userId,
        { date: TUESDAY, capacity: 12 },
        NOW,
      );

      expect(await change(current, limit(4))).toMatchObject({ ok: true });
    });
  });

  it("never changes existing orders when limit, hours, weight or mode change", async () => {
    await save({ weekdays: everyDay(open) });
    const { productId, variantId } = await variant({ agendaWeight: 2 });
    await order(TUESDAY, [{ variantId, quantity: 4, agendaWeight: 2 }]);
    const before = (await snapshot()).orders;

    await save({
      weekdays: everyDay({ capacity: 1, opensAt: "14:00", closesAt: "15:00" }),
    });
    await admin.product.update({
      where: { id: productId },
      data: { agendaWeight: 9 },
    });
    const current = await settings();
    await updateScheduleSettings(
      storeA.userId,
      {
        ...current,
        capacityMode: "units",
        confirmedOverLimit: [{ date: TUESDAY, used: 8, capacity: 1 }],
      },
      NOW,
    );

    expect((await snapshot()).orders).toEqual(before);
  });
});

describe("capacity exceptions", () => {
  it("sets, replaces and removes the exception of a date", async () => {
    const set = (date: string, capacity: number) =>
      setCapacityException(storeA.userId, { date, capacity }, NOW);

    expect(await set(TUESDAY, 3)).toEqual({ ok: true });
    expect(await set(TUESDAY, 0)).toEqual({ ok: true });
    expect(await set(MONDAY, 7)).toEqual({ ok: true });
    expect((await settings()).exceptions).toEqual([
      { date: MONDAY, capacity: 7 },
      { date: TUESDAY, capacity: 0 },
    ]);

    expect(
      await removeCapacityException(storeA.userId, { date: TUESDAY }, NOW),
    ).toEqual({ ok: true });
    expect((await settings()).exceptions).toEqual([
      { date: MONDAY, capacity: 7 },
    ]);
  });

  it("refuses a past date, without writing", async () => {
    const before = await snapshot();

    expect(
      await setCapacityException(
        storeA.userId,
        { date: "2026-12-13", capacity: 3 },
        NOW,
      ),
    ).toEqual({
      ok: false,
      reason: "INVALID",
      issues: [
        { path: ["date"], message: "Escolha uma data de hoje em diante." },
      ],
    });
    expect(await snapshot()).toEqual(before);
  });

  it("does not remove the exception of a past date", async () => {
    await admin.capacityException.create({
      data: { storeId: storeA.id, date: toDbDate("2026-12-13"), capacity: 1 },
    });
    const before = await snapshot();

    expect(
      await removeCapacityException(storeA.userId, { date: "2026-12-13" }, NOW),
    ).toEqual({
      ok: false,
      reason: "INVALID",
      issues: [
        { path: ["date"], message: "Escolha uma data de hoje em diante." },
      ],
    });
    expect(await snapshot()).toEqual(before);
  });

  it("lists only the exceptions from today on", async () => {
    await admin.capacityException.create({
      data: { storeId: storeA.id, date: toDbDate("2026-12-13"), capacity: 1 },
    });

    expect((await settings()).exceptions).toEqual([]);
  });

  it("does not change the exceptions of the other store", async () => {
    await setCapacityException(
      storeB.userId,
      { date: TUESDAY, capacity: 3 },
      NOW,
    );
    const before = await snapshot();

    await removeCapacityException(storeA.userId, { date: TUESDAY }, NOW);
    expect(await snapshot()).toEqual(before);
    expect((await settings(storeB)).exceptions).toEqual([
      { date: TUESDAY, capacity: 3 },
    ]);
  });
});

describe("checkSlot", () => {
  it("takes weight 3 and quantity 2 as 6 places in the units mode", async () => {
    await save({
      capacityMode: "units",
      weekdays: everyDay({ ...open, capacity: 11 }),
    });
    const used = await variant({ agendaWeight: 1, name: "Doce" });
    await order(TUESDAY, [{ ...used, quantity: 6, agendaWeight: 1 }]);
    const { variantId } = await variant({ agendaWeight: 3 });

    expect(await check([{ variantId, quantity: 2 }], TUESDAY)).toEqual({
      ok: false,
      reason: "FULL",
    });
    expect(await check([{ variantId, quantity: 1 }], TUESDAY)).toEqual({
      ok: true,
      remaining: 5,
    });
    // The same variant twice in the list adds up.
    expect(
      await check(
        [
          { variantId, quantity: 1 },
          { variantId, quantity: 1 },
        ],
        TUESDAY,
      ),
    ).toEqual({ ok: false, reason: "FULL" });
  });

  it("ignores the weight in the orders mode", async () => {
    await save({ weekdays: everyDay({ ...open, capacity: 2 }) });
    const { variantId } = await variant({ agendaWeight: 1000 });
    await order(TUESDAY, [{ variantId, quantity: 50, agendaWeight: 1000 }]);

    expect(await check([{ variantId, quantity: 99 }], TUESDAY)).toEqual({
      ok: true,
      remaining: 1,
    });
  });

  it("does not count cancelled orders", async () => {
    await save({ weekdays: everyDay({ ...open, capacity: 1 }) });
    const { variantId } = await variant();
    await order(TUESDAY, [{ variantId, quantity: 1, agendaWeight: 1 }], {
      status: "cancelled",
    });

    expect(await check([{ variantId, quantity: 1 }], TUESDAY)).toEqual({
      ok: true,
      remaining: 1,
    });
  });

  it("counts the weight copied into the order, not the current one", async () => {
    await save({
      capacityMode: "units",
      weekdays: everyDay({ ...open, capacity: 10 }),
    });
    const { productId, variantId } = await variant({ agendaWeight: 2 });
    await order(TUESDAY, [{ variantId, quantity: 2, agendaWeight: 2 }]);
    await admin.product.update({
      where: { id: productId },
      data: { agendaWeight: 1 },
    });

    expect(await check([{ variantId, quantity: 1 }], TUESDAY)).toEqual({
      ok: true,
      remaining: 6,
    });
  });

  it("returns zero places, never negative, after the limit went down", async () => {
    await save({ weekdays: everyDay({ ...open, capacity: 3 }) });
    const { variantId } = await variant();
    for (let i = 0; i < 3; i += 1) {
      await order(TUESDAY, [{ variantId, quantity: 1, agendaWeight: 1 }]);
    }
    await setCapacityException(
      storeA.userId,
      { date: TUESDAY, capacity: 1 },
      NOW,
    );

    expect(await check([{ variantId, quantity: 1 }], TUESDAY)).toEqual({
      ok: false,
      reason: "FULL",
    });
  });

  it("uses an exception only on its date, and zero closes the day", async () => {
    await save({ weekdays: everyDay(open) });
    const { variantId } = await variant();
    await setCapacityException(
      storeA.userId,
      { date: TUESDAY, capacity: 0 },
      NOW,
    );
    await setCapacityException(
      storeA.userId,
      { date: WEDNESDAY, capacity: 2 },
      NOW,
    );

    expect(await check([{ variantId, quantity: 1 }], TUESDAY)).toEqual({
      ok: false,
      reason: "CLOSED",
    });
    expect(await check([{ variantId, quantity: 1 }], WEDNESDAY)).toEqual({
      ok: true,
      remaining: 2,
    });
    expect(await check([{ variantId, quantity: 1 }], "2026-12-22")).toEqual({
      ok: true,
      remaining: 10,
    });
  });

  it("never offers a day without limit or hours, even with an exception", async () => {
    const weekdays = everyDay(open);
    weekdays[2] = { weekday: 2, ...closed };
    weekdays[3] = { weekday: 3, capacity: 5, opensAt: null, closesAt: null };
    await save({ weekdays });
    const { variantId } = await variant();
    for (const date of [TUESDAY, WEDNESDAY]) {
      await setCapacityException(storeA.userId, { date, capacity: 5 }, NOW);
      expect(await check([{ variantId, quantity: 1 }], date)).toEqual({
        ok: false,
        reason: "CLOSED",
      });
    }
  });

  it("offers Wednesday first with lead time 2 on Monday", async () => {
    await save({ weekdays: everyDay(open) });
    const short = await variant({ leadDays: 0, name: "Doce" });
    const long = await variant({ leadDays: 2 });
    const items = [
      { variantId: short.variantId, quantity: 1 },
      { variantId: long.variantId, quantity: 1 },
    ];

    expect(await check(items, TUESDAY)).toEqual({
      ok: false,
      reason: "LEAD_TIME",
    });
    expect(await check(items, WEDNESDAY)).toMatchObject({ ok: true });
    expect(await next(items)).toEqual({ date: WEDNESDAY });
  });

  it("checks the hours, both ends included, and the time on the same day", async () => {
    await save({ weekdays: everyDay(open) });
    const { variantId } = await variant();
    const items = [{ variantId, quantity: 1 }];
    const hours = { from: "09:00", to: "18:00" };

    expect(await check(items, TUESDAY, "09:00")).toMatchObject({ ok: true });
    expect(await check(items, TUESDAY, "18:00")).toMatchObject({ ok: true });
    expect(await check(items, TUESDAY, "18:01")).toEqual({
      ok: false,
      reason: "OUTSIDE_HOURS",
      hours,
    });
    expect(await check(items, MONDAY, "10:00")).toEqual({
      ok: false,
      reason: "PAST",
    });
    expect(await check(items, MONDAY, "10:01")).toMatchObject({ ok: true });
    expect(await check(items, "2026-12-13")).toEqual({
      ok: false,
      reason: "PAST",
    });
  });

  it.each([
    ["an inactive variant", { variantActive: false }],
    ["an inactive product", { productActive: false }],
    ["a variant of the other store", { store: storeB }],
    ["an unknown variant", { unknown: true }],
  ])("refuses %s", async (_what, change) => {
    await save({ weekdays: everyDay(open) });
    const store = "store" in change ? change.store : storeA;
    const { productId, variantId } = await variant({}, store);
    if ("variantActive" in change) {
      await admin.productVariant.update({
        where: { id: variantId },
        data: { active: false },
      });
    }
    if ("productActive" in change) {
      await admin.product.update({
        where: { id: productId },
        data: { active: false },
      });
    }
    const id = "unknown" in change ? randomUUID() : variantId;

    await expect(
      check([{ variantId: id, quantity: 1 }], TUESDAY),
    ).rejects.toBeInstanceOf(SlotItemError);
  });

  it.each([
    [[]],
    [[{ variantId: "x", quantity: 1 }]],
    [[{ variantId: randomUUID(), quantity: 0 }]],
    [[{ variantId: randomUUID(), quantity: 1.5 }]],
  ])("refuses the items %j", async (items) => {
    await expect(check(items, TUESDAY)).rejects.toThrow();
  });

  it.each([
    ["2027-02-29", undefined],
    [TUESDAY, "24:00"],
  ])("refuses the date %s at %s", async (date, time) => {
    const { variantId } = await variant();

    await expect(
      check([{ variantId, quantity: 1 }], date, time),
    ).rejects.toBeInstanceOf(RangeError);
  });

  it("needs the context of a store", async () => {
    const { variantId } = await variant();

    await expect(
      getDb().$transaction((tx) =>
        checkSlot(tx, [{ variantId, quantity: 1 }], TUESDAY, undefined, NOW),
      ),
    ).rejects.toThrow("Expected exactly one store in the context");
  });
});

describe("findNextDate", () => {
  it("skips closed and full days", async () => {
    const weekdays = everyDay({ ...open, capacity: 1 });
    weekdays[2] = { weekday: 2, ...closed };
    await save({ weekdays });
    const { variantId } = await variant();
    await order(MONDAY, [{ variantId, quantity: 1, agendaWeight: 1 }]);

    // Monday full, Tuesday closed.
    expect(await next([{ variantId, quantity: 1 }])).toEqual({
      date: WEDNESDAY,
    });
    expect(await next([{ variantId, quantity: 1 }], "2026-12-17")).toEqual({
      date: "2026-12-17",
    });
  });

  it("starts today when the date asked has passed", async () => {
    await save({ weekdays: everyDay(open) });
    const { variantId } = await variant();

    expect(await next([{ variantId, quantity: 1 }], "2026-01-01")).toEqual({
      date: MONDAY,
    });
  });

  it("says when the order is larger than every day", async () => {
    await save({
      capacityMode: "units",
      weekdays: everyDay({ ...open, capacity: 5 }),
    });
    const { variantId } = await variant({ agendaWeight: 3 });

    expect(await next([{ variantId, quantity: 2 }])).toEqual({
      none: "EXCEEDS_EVERY_DAY",
    });
  });

  it("says when no date is found", async () => {
    const { variantId } = await variant();

    expect(await next([{ variantId, quantity: 1 }])).toEqual({
      none: "NOT_FOUND",
    });

    await save({ weekdays: everyDay({ ...open, capacity: 1 }) });
    for (let day = 0; day <= 90; day += 1) {
      const date = new Date(Date.UTC(2026, 11, 14 + day))
        .toISOString()
        .slice(0, 10);
      await order(date, [{ variantId, quantity: 1, agendaWeight: 1 }]);
    }
    expect(await next([{ variantId, quantity: 1 }])).toEqual({
      none: "NOT_FOUND",
    });
  });

  it("looks at most 90 days ahead", async () => {
    await save({ weekdays: everyDay(open) });
    const { variantId } = await variant({ leadDays: 91 });

    expect(await next([{ variantId, quantity: 1 }])).toEqual({
      none: "NOT_FOUND",
    });

    const { variantId: inside } = await variant({ leadDays: 90, name: "Doce" });
    expect(await next([{ variantId: inside, quantity: 1 }])).toEqual({
      date: "2027-03-14",
    });
  });
});

describe("store isolation", () => {
  async function fillBoth() {
    for (const store of [storeA, storeB]) {
      await save({ weekdays: everyDay(open) }, store);
      await setCapacityException(
        store.userId,
        { date: TUESDAY, capacity: 3 },
        NOW,
      );
      const { variantId } = await variant({}, store);
      await order(TUESDAY, [{ variantId, quantity: 1, agendaWeight: 1 }], {
        store,
      });
    }
  }

  it("does not count the orders or the settings of the other store", async () => {
    await save({ weekdays: everyDay({ ...open, capacity: 1 }) });
    await save({ weekdays: everyDay({ ...open, capacity: 1 }) }, storeB);
    const own = await variant();
    const foreign = await variant({}, storeB);
    await order(TUESDAY, [{ ...foreign, quantity: 1, agendaWeight: 1 }], {
      store: storeB,
    });
    await setCapacityException(
      storeB.userId,
      { date: WEDNESDAY, capacity: 0 },
      NOW,
    );

    expect(await check([{ ...own, quantity: 1 }], TUESDAY)).toEqual({
      ok: true,
      remaining: 1,
    });
    expect(await check([{ ...own, quantity: 1 }], WEDNESDAY)).toEqual({
      ok: true,
      remaining: 1,
    });
  });

  it("sees and changes nothing of the other store without any filter", async () => {
    await fillBoth();
    const before = await snapshot();

    const seen = await inStore(async (tx) => ({
      weekdays: await tx.storeWeekday.count(),
      exceptions: await tx.capacityException.count(),
      orders: await tx.order.count(),
      items: await tx.orderItem.count(),
      stores: await tx.store.count(),
    }));
    expect(seen).toEqual({
      weekdays: 7,
      exceptions: 1,
      orders: 1,
      items: 1,
      stores: 1,
    });

    expect(
      await inStore(async (tx) => [
        await tx.storeWeekday.updateMany({
          where: { storeId: storeB.id },
          data: { capacity: 0 },
        }),
        await tx.capacityException.updateMany({
          where: { storeId: storeB.id },
          data: { capacity: 0 },
        }),
        await tx.capacityException.deleteMany({
          where: { storeId: storeB.id },
        }),
        await tx.store.updateMany({
          where: { id: storeB.id },
          data: { capacityMode: "units" },
        }),
      ]),
    ).toEqual([{ count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }]);
    expect(await snapshot()).toEqual(before);
  });

  it("sees nothing without a context", async () => {
    await fillBoth();
    const db = getDb();

    expect(
      await Promise.all([
        db.storeWeekday.findMany(),
        db.capacityException.findMany(),
        db.order.findMany(),
        db.orderItem.findMany(),
      ]),
    ).toEqual([[], [], [], []]);
  });

  it.each<[string, RegExp, (tx: Tx) => Promise<unknown>]>([
    [
      "a weekday in the other store",
      /row-level security/,
      (tx) =>
        tx.storeWeekday.create({ data: { storeId: storeB.id, weekday: 1 } }),
    ],
    [
      "an exception in the other store",
      /row-level security/,
      (tx) =>
        tx.capacityException.create({
          data: { storeId: storeB.id, date: toDbDate(TUESDAY), capacity: 1 },
        }),
    ],
    [
      // The reservation inserts orders only with a raw INSERT, which leaves out
      // the dates that Prisma sends: the creation time is never the caller's.
      "an order through Prisma, which sends the creation time",
      /denied|negada/,
      (tx) =>
        tx.order.create({
          data: {
            storeId: storeA.id,
            fulfillmentDate: toDbDate(TUESDAY),
            fulfillmentTime: toDbTime("10:00"),
            fulfillmentType: "pickup",
            deliveryFeeCents: 0,
            totalCents: 1,
            depositCents: 1,
            acceptanceKey: "x",
          },
        }),
    ],
    [
      "an order item in the other store",
      /row-level security/,
      (tx) =>
        tx.orderItem.create({
          data: {
            storeId: storeB.id,
            orderId: randomUUID(),
            variantId: randomUUID(),
            quantity: 1,
            productName: "x",
            unitPriceCents: 1,
            agendaWeight: 1,
          },
        }),
    ],
  ])("cannot create %s", async (_what, message, run) => {
    const before = await snapshot();

    await expect(inStore(run)).rejects.toThrow(message);
    expect(await snapshot()).toEqual(before);
  });

  it.each<[string, (tx: Tx) => Promise<unknown>]>([
    ["delete weekdays", (tx) => tx.storeWeekday.deleteMany()],
    ["delete orders", (tx) => tx.order.deleteMany()],
    ["delete order items", (tx) => tx.orderItem.deleteMany()],
    [
      "change an order",
      (tx) => tx.order.updateMany({ data: { status: "cancelled" } }),
    ],
    [
      "change an order item",
      (tx) => tx.orderItem.updateMany({ data: { quantity: 9 } }),
    ],
    [
      "move a weekday to another store",
      (tx) => tx.storeWeekday.updateMany({ data: { storeId: storeB.id } }),
    ],
    [
      "move an exception to another store",
      (tx) => tx.capacityException.updateMany({ data: { storeId: storeB.id } }),
    ],
  ])("cannot %s", async (_what, run) => {
    await fillBoth();
    const before = await snapshot();

    await expect(inStore(run)).rejects.toThrow(/denied|negada/);
    expect(await snapshot()).toEqual(before);
  });

  it("keeps an order item in the store of its order and of its variant", async () => {
    await fillBoth();
    const ownOrder = await admin.order.findFirstOrThrow({
      where: { storeId: storeA.id },
    });
    const foreignOrder = await admin.order.findFirstOrThrow({
      where: { storeId: storeB.id },
    });
    const own = await admin.productVariant.findFirstOrThrow({
      where: { storeId: storeA.id },
    });
    const foreign = await admin.productVariant.findFirstOrThrow({
      where: { storeId: storeB.id },
    });
    const item = {
      storeId: storeA.id,
      quantity: 1,
      productName: "x",
      unitPriceCents: 1,
      agendaWeight: 1,
    };

    await expect(
      admin.orderItem.create({
        data: { ...item, orderId: foreignOrder.id, variantId: own.id },
      }),
    ).rejects.toThrow(/order_item_store_id_order_id_fkey/);
    await expect(
      admin.orderItem.create({
        data: { ...item, orderId: ownOrder.id, variantId: foreign.id },
      }),
    ).rejects.toThrow(/order_item_store_id_variant_id_fkey/);
  });
});

describe("constraints", () => {
  it("never deletes a variant or a product with orders, even inactive", async () => {
    const { productId, variantId } = await variant();
    await order(TUESDAY, [{ variantId, quantity: 1, agendaWeight: 1 }]);
    await admin.productVariant.update({
      where: { id: variantId },
      data: { active: false },
    });

    await expect(
      admin.productVariant.delete({ where: { id: variantId } }),
    ).rejects.toThrow(/order_item_store_id_variant_id_fkey/);
    await expect(
      admin.product.delete({ where: { id: productId } }),
    ).rejects.toThrow(/fkey/);
  });

  it.each([
    ["store_weekday_capacity_range", { capacity: -1 }],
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

  it("capacity_exception_capacity_range rejects a negative limit", async () => {
    await expect(
      admin.capacityException.create({
        data: { storeId: storeA.id, date: toDbDate(TUESDAY), capacity: -1 },
      }),
    ).rejects.toThrow("capacity_exception_capacity_range");
  });

  it("accepts one order per acceptance key in each store", async () => {
    const { variantId } = await variant();
    const first = await order(TUESDAY, [
      { variantId, quantity: 1, agendaWeight: 1 },
    ]);
    const data = {
      storeId: storeA.id,
      fulfillmentDate: first.fulfillmentDate,
      fulfillmentTime: first.fulfillmentTime,
      fulfillmentType: first.fulfillmentType,
      deliveryFeeCents: 0,
      totalCents: 1,
      depositCents: 0,
      acceptanceKey: first.acceptanceKey,
    };

    await expect(admin.order.create({ data })).rejects.toMatchObject({
      code: "P2002",
    });
    await expect(
      admin.order.create({ data: { ...data, storeId: storeB.id } }),
    ).resolves.toMatchObject({ acceptanceKey: first.acceptanceKey });
  });

  it.each([
    ["order_pickup_without_fee", { deliveryFeeCents: 100 }],
    [
      "order_delivery_fee_cents_range",
      { fulfillmentType: "delivery", deliveryFeeCents: 100001 },
    ],
    ["order_deposit_cents_range", { depositCents: 5001 }],
    ["order_deposit_cents_range", { depositCents: -1 }],
    // A negative total also breaks the deposit range, so either check may answer.
    [/order_(total|deposit)_cents_range/, { totalCents: -1, depositCents: 0 }],
    ["order_acceptance_key_length", { acceptanceKey: "" }],
  ] as const)("%s rejects %j", async (constraint, change) => {
    await expect(
      admin.order.create({
        data: {
          storeId: storeA.id,
          fulfillmentDate: toDbDate(TUESDAY),
          fulfillmentTime: toDbTime("10:00"),
          fulfillmentType: "pickup",
          deliveryFeeCents: 0,
          totalCents: 5000,
          depositCents: 2500,
          acceptanceKey: randomUUID(),
          ...change,
        },
      }),
    ).rejects.toThrow(constraint);
  });

  it.each([
    ["order_item_quantity_range", { quantity: 0 }],
    ["order_item_product_name_length", { productName: "" }],
    ["order_item_variant_name_length", { variantName: "x".repeat(81) }],
    ["order_item_unit_price_cents_range", { unitPriceCents: 0 }],
    ["order_item_agenda_weight_range", { agendaWeight: 1001 }],
  ])("%s rejects %j", async (constraint, change) => {
    const { variantId } = await variant();
    const { id: orderId } = await order(TUESDAY, []);

    await expect(
      admin.orderItem.create({
        data: {
          storeId: storeA.id,
          orderId,
          variantId,
          quantity: 1,
          productName: "Bolo",
          unitPriceCents: 1,
          agendaWeight: 1,
          ...change,
        },
      }),
    ).rejects.toThrow(constraint);
  });
});
