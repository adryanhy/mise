import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { toDbDate, toDbTime } from "@/lib/business-date";
import { setProductActive } from "@/server/catalog/products";
import {
  reserveInStore,
  reserveOrder,
  ReservationBusyError,
  type ReserveInput,
  type ReserveResult,
} from "@/server/orders/reserve";
import { setCapacityException } from "@/server/schedule/settings";
import { lockStore } from "@/server/store/lock";
import { withUserStore } from "@/server/with-store";
import {
  createLocalAdminClient,
  localDatabaseUrl,
} from "../../prisma/local-admin";

const storeA = { id: randomUUID(), userId: randomUUID(), name: "Reserve A" };
const storeB = { id: randomUUID(), userId: randomUUID(), name: "Reserve B" };
const ids = [storeA.id, storeB.id];
const inStores = { storeId: { in: ids } };

// Monday, 2026-12-14, 10:00 in São Paulo.
const NOW = new Date("2026-12-14T13:00:00Z");
const MONDAY = "2026-12-14";
const TUESDAY = "2026-12-15";
const WEDNESDAY = "2026-12-16";

let admin: PrismaClient;
// `getDb` keeps its client here. A larger pool gives each of the 50 parallel
// reservations a connection of its own.
const cache = globalThis as typeof globalThis & { prisma?: PrismaClient };

async function clear() {
  await admin.orderItem.deleteMany({ where: inStores });
  await admin.order.deleteMany({ where: inStores });
  await admin.capacityException.deleteMany({ where: inStores });
  await admin.storeWeekday.deleteMany({ where: inStores });
  await admin.productVariant.deleteMany({ where: inStores });
  await admin.product.deleteMany({ where: inStores });
}

/** Every day open from 09:00 to 18:00, with the same limit. */
async function openEveryDay(capacity: number, store = storeA) {
  await admin.storeWeekday.deleteMany({ where: { storeId: store.id } });
  await admin.storeWeekday.createMany({
    data: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      storeId: store.id,
      weekday,
      capacity,
      opensAt: toDbTime("09:00"),
      closesAt: toDbTime("18:00"),
    })),
  });
}

beforeAll(async () => {
  admin = createLocalAdminClient();
  await cache.prisma?.$disconnect();
  cache.prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: localDatabaseUrl("DATABASE_URL").href,
      max: 60,
    }),
  });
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
    data: { capacityMode: "orders", depositBps: 5000, deliveryFeeCents: 1000 },
  });
  await openEveryDay(10);
});

afterAll(async () => {
  await clear();
  await admin.storeMember.deleteMany({ where: inStores });
  await admin.store.deleteMany({ where: { id: { in: ids } } });
  await Promise.all([admin.$disconnect(), cache.prisma?.$disconnect()]);
  delete cache.prisma;
});

async function variant(
  {
    priceCents = 5000,
    agendaWeight = 1,
    leadDays = 0,
    allowsDelivery = true,
    name = "Bolo",
    variantName = null as string | null,
  } = {},
  store = storeA,
) {
  const product = await admin.product.create({
    data: {
      storeId: store.id,
      name: `${name} ${randomUUID()}`.slice(0, 80),
      leadDays,
      allowsDelivery,
      agendaWeight,
      variants: { create: { priceCents, name: variantName } },
    },
    select: { id: true, name: true, variants: { select: { id: true } } },
  });
  return {
    productId: product.id,
    productName: product.name,
    variantId: product.variants[0]!.id,
  };
}

function reserve(
  input: Partial<ReserveInput> & Pick<ReserveInput, "items">,
  { store = storeA, now = NOW } = {},
): Promise<ReserveResult> {
  return reserveOrder(
    store.userId,
    {
      acceptanceKey: randomUUID(),
      date: TUESDAY,
      time: "10:00",
      type: "pickup",
      expectedTotalCents: 5000,
      ...input,
    },
    now,
  );
}

const orders = () =>
  admin.order.findMany({
    where: inStores,
    include: { items: { orderBy: { productName: "asc" } } },
    orderBy: { createdAt: "asc" },
  });

describe("reserveOrder", () => {
  it("creates an order awaiting the deposit, with copies of the items", async () => {
    const cake = await variant({ priceCents: 4550, agendaWeight: 3 });
    const pie = await variant({
      priceCents: 1999,
      name: "Torta",
      variantName: "Grande",
    });

    const result = await reserve({
      items: [
        { variantId: cake.variantId, quantity: 2 },
        { variantId: pie.variantId, quantity: 1 },
      ],
      expectedTotalCents: 2 * 4550 + 1999,
    });

    expect(result).toEqual({
      ok: true,
      orderId: expect.any(String),
      created: true,
    });
    const [order, ...others] = await orders();
    expect(others).toEqual([]);
    expect(order).toMatchObject({
      id: result.ok && result.orderId,
      storeId: storeA.id,
      status: "awaiting_deposit",
      fulfillmentDate: toDbDate(TUESDAY),
      fulfillmentTime: toDbTime("10:00"),
      fulfillmentType: "pickup",
      deliveryFeeCents: 0,
      totalCents: 11099,
      // 5549.5 goes up.
      depositCents: 5550,
      items: [
        {
          variantId: cake.variantId,
          quantity: 2,
          productName: cake.productName,
          variantName: null,
          unitPriceCents: 4550,
          agendaWeight: 3,
        },
        {
          variantId: pie.variantId,
          quantity: 1,
          productName: pie.productName,
          variantName: "Grande",
          unitPriceCents: 1999,
          agendaWeight: 1,
        },
      ].sort((a, b) => (a.productName < b.productName ? -1 : 1)),
    });
  });

  it("adds the delivery fee of the store", async () => {
    const { variantId } = await variant();

    expect(
      await reserve({
        items: [{ variantId, quantity: 1 }],
        type: "delivery",
        expectedTotalCents: 6000,
      }),
    ).toMatchObject({ ok: true });
    expect((await orders())[0]).toMatchObject({
      fulfillmentType: "delivery",
      deliveryFeeCents: 1000,
      totalCents: 6000,
      depositCents: 3000,
    });
  });

  it("takes the deposit percentage of the store", async () => {
    await admin.store.update({
      where: { id: storeA.id },
      data: { depositBps: 3333 },
    });
    const { variantId } = await variant({ priceCents: 3 });

    await reserve({
      items: [{ variantId, quantity: 1 }],
      expectedTotalCents: 3,
    });
    expect((await orders())[0]).toMatchObject({
      totalCents: 3,
      depositCents: 1,
    });
  });

  it("adds up the same variant listed twice", async () => {
    await admin.store.update({
      where: { id: storeA.id },
      data: { capacityMode: "units" },
    });
    await openEveryDay(6);
    const { variantId } = await variant({ agendaWeight: 2 });

    expect(
      await reserve({
        items: [
          { variantId, quantity: 1 },
          { variantId, quantity: 2 },
        ],
        expectedTotalCents: 15000,
      }),
    ).toMatchObject({ ok: true });
    const [order] = await orders();
    expect(order?.items).toEqual([
      expect.objectContaining({ variantId, quantity: 3, agendaWeight: 2 }),
    ]);
    expect(
      await reserve({
        items: [{ variantId, quantity: 1 }],
        expectedTotalCents: 5000,
      }),
    ).toEqual({ ok: false, reason: "FULL", next: { date: WEDNESDAY } });
  });

  it.each([4999, 5001, 0])(
    "refuses an expected total of %i, without writing",
    async (expectedTotalCents) => {
      const { variantId } = await variant();

      expect(
        await reserve({
          items: [{ variantId, quantity: 1 }],
          expectedTotalCents,
        }),
      ).toEqual({ ok: false, reason: "PRICE_CHANGED" });
      expect(await orders()).toEqual([]);
    },
  );

  it("never takes the fee from the caller", async () => {
    const { variantId } = await variant();

    expect(
      await reserve({
        items: [{ variantId, quantity: 1 }],
        type: "delivery",
        expectedTotalCents: 5000,
      }),
    ).toEqual({ ok: false, reason: "PRICE_CHANGED" });
  });

  it("refuses a total larger than an int, without writing", async () => {
    const { variantId } = await variant({ priceCents: 10_000_000 });

    expect(
      await reserve({
        items: [{ variantId, quantity: 10_000 }],
        expectedTotalCents: 2_147_483_647,
      }),
    ).toEqual({ ok: false, reason: "PRICE_CHANGED" });
    expect(await orders()).toEqual([]);
  });

  it("refuses delivery without a fee or with an item that is not delivered", async () => {
    const delivered = await variant();
    const pickupOnly = await variant({ allowsDelivery: false, name: "Torta" });
    const both = [
      { variantId: delivered.variantId, quantity: 1 },
      { variantId: pickupOnly.variantId, quantity: 1 },
    ];

    expect(
      await reserve({
        items: both,
        type: "delivery",
        expectedTotalCents: 11000,
      }),
    ).toEqual({ ok: false, reason: "DELIVERY_UNAVAILABLE" });
    // The same items can be picked up.
    expect(
      await reserve({ items: both, expectedTotalCents: 10000 }),
    ).toMatchObject({ ok: true });

    await admin.store.update({
      where: { id: storeA.id },
      data: { deliveryFeeCents: null },
    });
    expect(
      await reserve({
        items: [{ variantId: delivered.variantId, quantity: 1 }],
        type: "delivery",
        expectedTotalCents: 5000,
      }),
    ).toEqual({ ok: false, reason: "DELIVERY_UNAVAILABLE" });
    expect(await orders()).toHaveLength(1);
  });

  it.each([
    ["an inactive variant", "variant"],
    ["an inactive product", "product"],
    ["a variant of the other store", "foreign"],
    ["an unknown variant", "unknown"],
  ])("refuses %s, without writing", async (_what, kind) => {
    const store = kind === "foreign" ? storeB : storeA;
    const { productId, variantId } = await variant({}, store);
    if (kind === "variant") {
      await admin.productVariant.update({
        where: { id: variantId },
        data: { active: false },
      });
    }
    if (kind === "product") {
      await admin.product.update({
        where: { id: productId },
        data: { active: false },
      });
    }
    const own = await variant({ name: "Torta" });

    expect(
      await reserve({
        items: [
          { variantId: own.variantId, quantity: 1 },
          {
            variantId: kind === "unknown" ? randomUUID() : variantId,
            quantity: 1,
          },
        ],
        expectedTotalCents: 10000,
      }),
    ).toEqual({ ok: false, reason: "ITEM_UNAVAILABLE" });
    expect(await orders()).toEqual([]);
  });

  it("keeps the order when the price changes after the acceptance", async () => {
    const { productId, variantId } = await variant();
    await reserve({
      items: [{ variantId, quantity: 2 }],
      expectedTotalCents: 10000,
    });
    const before = await orders();

    await admin.productVariant.update({
      where: { id: variantId },
      data: { priceCents: 9999, name: "Nova" },
    });
    await admin.product.update({
      where: { id: productId },
      data: { name: "Outro nome", agendaWeight: 9 },
    });

    expect(await orders()).toEqual(before);
    expect(
      await reserve({
        items: [{ variantId, quantity: 1 }],
        expectedTotalCents: 5000,
      }),
    ).toEqual({ ok: false, reason: "PRICE_CHANGED" });
  });
});

describe("acceptance key", () => {
  it("returns the same order for the same acceptance", async () => {
    const cake = await variant();
    const pie = await variant({ name: "Torta" });
    const input = {
      acceptanceKey: "aceite-1",
      items: [
        { variantId: cake.variantId, quantity: 2 },
        { variantId: pie.variantId, quantity: 1 },
      ],
      expectedTotalCents: 15000,
    };
    const first = await reserve(input);
    if (!first.ok) throw new Error("Refused");

    // Another order of the items, split, after a price change and cancelled.
    await admin.productVariant.update({
      where: { id: cake.variantId },
      data: { priceCents: 1 },
    });
    await admin.order.update({
      where: { id: first.orderId },
      data: { status: "cancelled" },
    });
    expect(
      await reserve({
        ...input,
        items: [
          { variantId: pie.variantId, quantity: 1 },
          { variantId: cake.variantId, quantity: 1 },
          { variantId: cake.variantId, quantity: 1 },
        ],
        expectedTotalCents: 1,
      }),
    ).toEqual({ ok: true, orderId: first.orderId, created: false });
    expect(await orders()).toHaveLength(1);
  });

  it.each([
    { date: WEDNESDAY },
    { time: "11:00" },
    { type: "delivery" as const },
    { quantity: 3 },
    { other: true },
  ])("refuses the same key with other data: %j", async (change) => {
    const cake = await variant();
    const pie = await variant({ name: "Torta" });
    await reserve({
      acceptanceKey: "aceite-1",
      items: [{ variantId: cake.variantId, quantity: 2 }],
      expectedTotalCents: 10000,
    });
    const {
      quantity = 2,
      other,
      ...fields
    } = {
      other: false,
      ...change,
    };
    const items = [{ variantId: cake.variantId, quantity }];
    if (other) items.push({ variantId: pie.variantId, quantity: 1 });

    expect(
      await reserve({
        acceptanceKey: "aceite-1",
        items,
        expectedTotalCents: 10000,
        ...fields,
      }),
    ).toEqual({ ok: false, reason: "KEY_REUSED" });
    expect(await orders()).toHaveLength(1);
  });

  it("uses the same key in another store for another order", async () => {
    const own = await variant();
    const foreign = await variant({}, storeB);
    await openEveryDay(10, storeB);

    const a = await reserve({
      acceptanceKey: "aceite-1",
      items: [{ variantId: own.variantId, quantity: 1 }],
    });
    const b = await reserve(
      {
        acceptanceKey: "aceite-1",
        items: [{ variantId: foreign.variantId, quantity: 1 }],
      },
      { store: storeB },
    );

    expect([a.ok && a.created, b.ok && b.created]).toEqual([true, true]);
  });

  it("creates only one order for the same key in parallel", async () => {
    const { variantId } = await variant();
    const input = {
      acceptanceKey: "aceite-paralelo",
      items: [{ variantId, quantity: 1 }],
    };

    const results = await Promise.all(
      Array.from({ length: 20 }, () => reserve(input)),
    );

    const [order, ...others] = await orders();
    expect(others).toEqual([]);
    expect(results).toContainEqual({
      ok: true,
      orderId: order?.id,
      created: true,
    });
    expect(results.filter((r) => r.ok && !r.created)).toHaveLength(19);
    expect(results.every((r) => r.ok && r.orderId === order?.id)).toBe(true);
  });
});

describe("dates", () => {
  it.each<[string, Partial<ReserveInput>, ReserveResult]>([
    [
      "a full date",
      {},
      { ok: false, reason: "FULL", next: { date: WEDNESDAY } },
    ],
    [
      "a past time",
      { date: MONDAY, time: "09:59" },
      { ok: false, reason: "PAST", next: { date: WEDNESDAY } },
    ],
    [
      "a time outside the hours",
      { time: "18:01" },
      { ok: false, reason: "OUTSIDE_HOURS", next: { date: WEDNESDAY } },
    ],
  ])("refuses %s, with the next date", async (_what, input, expected) => {
    await openEveryDay(1);
    const { variantId } = await variant();
    // Takes Monday and Tuesday.
    for (const date of [MONDAY, TUESDAY]) {
      await reserve({
        items: [{ variantId, quantity: 1 }],
        date,
        time: "17:00",
      });
    }

    expect(
      await reserve({ items: [{ variantId, quantity: 1 }], ...input }),
    ).toEqual(expected);
    expect(await orders()).toHaveLength(2);
  });

  it("refuses a closed date and the lead time, with the next date", async () => {
    const { variantId } = await variant({ leadDays: 2 });
    await setCapacityException(
      storeA.userId,
      { date: WEDNESDAY, capacity: 0 },
      NOW,
    );
    const items = [{ variantId, quantity: 1 }];

    expect(await reserve({ items, date: TUESDAY })).toEqual({
      ok: false,
      reason: "LEAD_TIME",
      next: { date: "2026-12-17" },
    });
    expect(await reserve({ items, date: WEDNESDAY })).toEqual({
      ok: false,
      reason: "CLOSED",
      next: { date: "2026-12-17" },
    });
  });

  it("returns no next date when none is found", async () => {
    await openEveryDay(1);
    const { variantId } = await variant({ agendaWeight: 2 });
    await admin.store.update({
      where: { id: storeA.id },
      data: { capacityMode: "units" },
    });

    expect(await reserve({ items: [{ variantId, quantity: 1 }] })).toEqual({
      ok: false,
      reason: "FULL",
      next: null,
    });
  });

  it("accepts today + 90 and refuses later, with the next date from today", async () => {
    const { variantId } = await variant();
    const items = [{ variantId, quantity: 1 }];

    expect(await reserve({ items, date: "2027-03-15", time: "09:00" })).toEqual(
      { ok: false, reason: "TOO_FAR", next: { date: MONDAY } },
    );
    expect(await reserve({ items, date: "9999-12-31" })).toEqual({
      ok: false,
      reason: "TOO_FAR",
      next: { date: MONDAY },
    });
    expect(
      await reserve({ items, date: "2027-03-14", time: "09:00" }),
    ).toMatchObject({ ok: true });
  });

  it("counts today and +90 in São Paulo, with the server in UTC", async () => {
    const { variantId } = await variant();
    // 23:59 of Monday in São Paulo is already Tuesday in UTC.
    const lateMonday = new Date("2026-12-15T02:59:00Z");

    expect(
      await reserve(
        { items: [{ variantId, quantity: 1 }], date: "2027-03-14" },
        { now: lateMonday },
      ),
    ).toMatchObject({ ok: true });
    expect(
      await reserve(
        { items: [{ variantId, quantity: 1 }], date: MONDAY, time: "18:00" },
        { now: lateMonday },
      ),
    ).toEqual({ ok: false, reason: "PAST", next: { date: TUESDAY } });
  });
});

describe("invalid input", () => {
  it.each<Partial<ReserveInput>>([
    { date: "2027-02-29" },
    { date: "10000-01-01" },
    { time: "24:00" },
    { acceptanceKey: "" },
    { acceptanceKey: "k".repeat(201) },
    { expectedTotalCents: -1 },
    { expectedTotalCents: 1.5 },
    { items: [] },
  ])("throws before writing: %j", async (change) => {
    const { variantId } = await variant();

    await expect(
      reserve({ items: [{ variantId, quantity: 1 }], ...change }),
    ).rejects.toThrow();
    expect(await orders()).toEqual([]);
  });

  it("refuses a store that is not the one of the context", async () => {
    const { variantId } = await variant({}, storeB);

    await expect(
      withUserStore(storeA.userId, (tx) =>
        reserveInStore(
          tx,
          storeB.id,
          {
            acceptanceKey: "k",
            items: [{ variantId, quantity: 1 }],
            date: TUESDAY,
            time: "10:00",
            type: "pickup",
            expectedTotalCents: 5000,
          },
          NOW,
        ),
      ),
    ).rejects.toThrow("The store is not the one of the context");
    expect(await orders()).toEqual([]);
  });
});

describe("concurrency", () => {
  it("takes the last place only once, 20 times in a row", async () => {
    await openEveryDay(1);
    const { variantId } = await variant();

    for (let round = 0; round < 20; round += 1) {
      await admin.orderItem.deleteMany({ where: inStores });
      await admin.order.deleteMany({ where: inStores });

      const results = await Promise.all(
        Array.from({ length: 50 }, () =>
          reserve({ items: [{ variantId, quantity: 1 }] }),
        ),
      );

      expect(results.filter((r) => r.ok && r.created)).toHaveLength(1);
      expect(results.filter((r) => !r.ok)).toEqual(
        Array.from({ length: 49 }, () => ({
          ok: false,
          reason: "FULL",
          next: { date: WEDNESDAY },
        })),
      );
      expect(
        await admin.order.count({
          where: { storeId: storeA.id, fulfillmentDate: toDbDate(TUESDAY) },
        }),
      ).toBe(1);
    }
  }, 120_000);

  it("never passes the limit in the units mode, with different weights", async () => {
    await admin.store.update({
      where: { id: storeA.id },
      data: { capacityMode: "units" },
    });
    await openEveryDay(17);
    const weights = [1, 2, 3, 5];
    const variants = await Promise.all(
      weights.map((agendaWeight, i) =>
        variant({ agendaWeight, priceCents: 100, name: `Peso ${i}` }),
      ),
    );

    for (let round = 0; round < 5; round += 1) {
      await admin.orderItem.deleteMany({ where: inStores });
      await admin.order.deleteMany({ where: inStores });

      const results = await Promise.all(
        Array.from({ length: 50 }, (_, i) => {
          const quantity = 1 + (i % 3);
          return reserve({
            items: [{ variantId: variants[i % 4]!.variantId, quantity }],
            expectedTotalCents: 100 * quantity,
          });
        }),
      );

      const items = await admin.orderItem.findMany({ where: inStores });
      const used = items.reduce(
        (sum, { quantity, agendaWeight }) => sum + quantity * agendaWeight,
        0,
      );
      expect(used).toBeLessThanOrEqual(17);
      expect(results.filter((r) => r.ok).length).toBeGreaterThan(0);
      expect(results.every((r) => r.ok || r.reason === "FULL")).toBe(true);
    }
  }, 60_000);

  it("uses the limit in force after the lock", async () => {
    const { variantId } = await variant();
    await reserve({ items: [{ variantId, quantity: 1 }] });
    const events: string[] = [];

    let pending: Promise<ReserveResult> | undefined;
    await withUserStore(storeA.userId, async (tx, storeId) => {
      await lockStore(tx, storeId);
      await tx.capacityException.create({
        data: { storeId, date: toDbDate(TUESDAY), capacity: 1 },
      });
      pending = reserve({ items: [{ variantId, quantity: 1 }] }).then((r) => {
        events.push("reserved");
        return r;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      events.push("committed");
    });

    expect(await pending).toEqual({
      ok: false,
      reason: "FULL",
      next: { date: WEDNESDAY },
    });
    expect(events).toEqual(["committed", "reserved"]);
    expect(await orders()).toHaveLength(1);
  });

  it("makes catalog writes wait for the store lock", async () => {
    const { productId } = await variant();
    const { updatedAt } = await admin.product.findUniqueOrThrow({
      where: { id: productId },
    });
    const events: string[] = [];

    let pending: Promise<unknown> | undefined;
    await withUserStore(storeA.userId, async (tx, storeId) => {
      await lockStore(tx, storeId);
      pending = setProductActive(storeA.userId, {
        id: productId,
        active: false,
        updatedAt,
      }).then((r) => {
        events.push("saved");
        return r;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      events.push("committed");
    });

    expect(await pending).toMatchObject({ ok: true });
    expect(events).toEqual(["committed", "saved"]);
  });

  it("gives up after 5 seconds of waiting, without writing", async () => {
    const { variantId } = await variant();
    let result: Promise<unknown> | undefined;
    const started = Date.now();

    await withUserStore(
      storeA.userId,
      async (tx, storeId) => {
        await lockStore(tx, storeId);
        result = reserve({ items: [{ variantId, quantity: 1 }] }).catch(
          (error: unknown) => error,
        );
        await result;
      },
      { timeout: 15_000 },
    );

    expect(await result).toBeInstanceOf(ReservationBusyError);
    const waited = Date.now() - started;
    expect(waited).toBeGreaterThanOrEqual(5_000);
    expect(waited).toBeLessThan(9_000);
    expect(await orders()).toEqual([]);
  }, 20_000);

  it("takes no place when the transaction fails in the middle", async () => {
    const { variantId } = await variant();
    await openEveryDay(1);

    await expect(
      withUserStore(storeA.userId, async (tx, storeId) => {
        const result = await reserveInStore(
          tx,
          storeId,
          {
            acceptanceKey: "queda",
            items: [{ variantId, quantity: 1 }],
            date: TUESDAY,
            time: "10:00",
            type: "pickup",
            expectedTotalCents: 5000,
          },
          NOW,
        );
        expect(result).toMatchObject({ ok: true, created: true });
        throw new Error("Connection lost");
      }),
    ).rejects.toThrow("Connection lost");

    expect(await orders()).toEqual([]);
    expect(
      await reserve({
        acceptanceKey: "queda",
        items: [{ variantId, quantity: 1 }],
      }),
    ).toMatchObject({ ok: true, created: true });
  });
});

describe("permissions", () => {
  it("cannot choose the status or the creation time of an order", async () => {
    for (const column of ["status", "created_at"]) {
      await expect(
        withUserStore(storeA.userId, (tx, storeId) =>
          column === "status"
            ? tx.$executeRaw`
                INSERT INTO app."order" (store_id, status, fulfillment_date,
                  fulfillment_time, fulfillment_type, delivery_fee_cents,
                  total_cents, deposit_cents, acceptance_key)
                VALUES (${storeId}::uuid, 'confirmed', ${TUESDAY}::date,
                  '10:00', 'pickup', 0, 1, 0, 'x')`
            : tx.$executeRaw`
                INSERT INTO app."order" (store_id, created_at, fulfillment_date,
                  fulfillment_time, fulfillment_type, delivery_fee_cents,
                  total_cents, deposit_cents, acceptance_key)
                VALUES (${storeId}::uuid, now() - interval '1 day',
                  ${TUESDAY}::date, '10:00', 'pickup', 0, 1, 0, 'x')`,
        ),
      ).rejects.toThrow(/denied|negada/);
    }
    expect(await orders()).toEqual([]);
  });

  it("cannot create an order or an item in the other store", async () => {
    const own = await variant();
    await reserve({ items: [{ variantId: own.variantId, quantity: 1 }] });
    const [order] = await orders();

    await expect(
      withUserStore(
        storeA.userId,
        (tx) =>
          tx.$executeRaw`
          INSERT INTO app."order" (store_id, fulfillment_date, fulfillment_time,
            fulfillment_type, delivery_fee_cents, total_cents, deposit_cents,
            acceptance_key)
          VALUES (${storeB.id}::uuid, ${TUESDAY}::date, '10:00', 'pickup', 0, 1,
            0, 'x')`,
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      withUserStore(storeA.userId, (tx) =>
        tx.orderItem.create({
          data: {
            storeId: storeB.id,
            orderId: order!.id,
            variantId: own.variantId,
            quantity: 1,
            productName: "x",
            unitPriceCents: 1,
            agendaWeight: 1,
          },
        }),
      ),
    ).rejects.toThrow(/row-level security/);
    expect(await orders()).toHaveLength(1);
  });
});
