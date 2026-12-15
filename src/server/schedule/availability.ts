import "server-only";
import { z } from "zod";
import {
  addDays,
  businessNow,
  fromDbDate,
  fromDbTime,
  isBusinessDate,
  isBusinessTime,
  toDbDate,
  weekdayOf,
} from "@/lib/business-date";
import type {
  CapacityMode,
  OverLimitDate,
  WeekdaySchedule,
} from "@/lib/validation/schedule";
import type { Tx } from "@/server/with-store";

export type Unavailable =
  /** The date, or the time on the same day, has passed. */
  | "PAST"
  /** Earlier than the lead time of the items allows. */
  | "LEAD_TIME"
  /** Without capacity, without hours or with capacity zero. */
  | "CLOSED"
  /** The time is not between the opening and the closing, both included. */
  | "OUTSIDE_HOURS"
  /** Fewer free places than the order needs. */
  | "FULL";

export type SlotResult =
  /** `remaining` counts the free places before this order. */
  | { ok: true; remaining: number }
  | { ok: false; reason: Unavailable; hours?: { from: string; to: string } };

export type NextDateResult =
  { date: string } | { none: "EXCEEDS_EVERY_DAY" | "NOT_FOUND" };

/**
 * How far `findNextDate` looks, in days after the first candidate, inclusive:
 * 91 dates, from `max(from, today)` to that date + 90.
 */
export const SEARCH_DAYS = 90;

export const slotItemsSchema = z
  .array(
    z.object({
      variantId: z.uuid(),
      quantity: z.int().min(1).max(10_000),
    }),
  )
  .min(1)
  .max(100);

export type SlotItem = z.input<typeof slotItemsSchema>[number];

/** An item is not an active variant of an active product of the store. */
export class SlotItemError extends Error {
  constructor() {
    super("An item is not available in the store");
    this.name = "SlotItemError";
  }
}

type Day = { capacity: number; from: string; to: string };

/** What the calculation needs, read once from the database. */
export type Schedule = {
  weekdays: ReadonlyMap<
    number,
    { capacity: number | null; opensAt: string | null; closesAt: string | null }
  >;
  exceptions: ReadonlyMap<string, number>;
  /** Places taken on each date, already in the mode of the store. */
  used: ReadonlyMap<string, number>;
};

/** The limit and the hours of a date, or null when it is closed. */
export function dayOf(schedule: Schedule, date: string): Day | null {
  const day = schedule.weekdays.get(weekdayOf(date));
  // An exception replaces only the limit, so it never opens a day without hours.
  if (!day || day.capacity === null || !day.opensAt || !day.closesAt) {
    return null;
  }
  const capacity = schedule.exceptions.get(date) ?? day.capacity;
  if (capacity === 0) return null;
  return { capacity, from: day.opensAt, to: day.closesAt };
}

/** Pure, so that every rule is tested without a database. */
export function evaluateSlot(
  schedule: Schedule,
  order: { leadDays: number; need: number },
  now: { date: string; time: string },
  date: string,
  time?: string,
): SlotResult {
  if (date < now.date || (date === now.date && time && time <= now.time)) {
    return { ok: false, reason: "PAST" };
  }
  if (date < addDays(now.date, order.leadDays)) {
    return { ok: false, reason: "LEAD_TIME" };
  }

  const day = dayOf(schedule, date);
  if (!day) return { ok: false, reason: "CLOSED" };
  const hours = { from: day.from, to: day.to };
  if (time && (time < day.from || time > day.to)) {
    return { ok: false, reason: "OUTSIDE_HOURS", hours };
  }
  // Without a time, today counts only while a later time is left.
  if (!time && date === now.date && day.to <= now.time) {
    return { ok: false, reason: "PAST" };
  }

  // Lowering a limit never changes an order, so the use can be above it.
  const remaining = Math.max(0, day.capacity - (schedule.used.get(date) ?? 0));
  if (order.need > remaining) return { ok: false, reason: "FULL" };
  return { ok: true, remaining };
}

/**
 * Whether `date`, and `time` when given, can take an order with these items.
 * Runs in the transaction of `withUserStore`, and never calls the AI.
 */
export async function checkSlot(
  tx: Tx,
  items: SlotItem[],
  date: string,
  time?: string,
  now: Date = new Date(),
): Promise<SlotResult> {
  if (!isBusinessDate(date)) throw new RangeError("Invalid date");
  if (time !== undefined && !isBusinessTime(time)) {
    throw new RangeError("Invalid time");
  }
  const { schedule, order } = await load(tx, items, date, date);
  return evaluateSlot(schedule, order, businessNow(now), date, time);
}

/** The first date from `from` on that takes the order, at most 90 days ahead. */
export async function findNextDate(
  tx: Tx,
  items: SlotItem[],
  from: string,
  now: Date = new Date(),
): Promise<NextDateResult> {
  if (!isBusinessDate(from)) throw new RangeError("Invalid date");
  const current = businessNow(now);
  const first = from > current.date ? from : current.date;
  const last = addDays(first, SEARCH_DAYS);
  const { schedule, order } = await load(tx, items, first, last);

  let open = false;
  let fits = false;
  for (let date = first; date <= last; date = addDays(date, 1)) {
    if (evaluateSlot(schedule, order, current, date).ok) return { date };
    const day = dayOf(schedule, date);
    open ||= day !== null;
    fits ||= day !== null && order.need <= day.capacity;
  }
  return { none: open && !fits ? "EXCEEDS_EVERY_DAY" : "NOT_FOUND" };
}

/**
 * Dates from today on that would be above their limit in `mode`. Writes nothing:
 * a change of mode never cancels an order, the date only takes no new ones.
 * `weekdays` is a week about to be saved; without it, the saved one counts.
 */
export async function previewModeChange(
  tx: Tx,
  mode: CapacityMode,
  now: Date = new Date(),
  weekdays?: WeekdaySchedule[],
): Promise<OverLimitDate[]> {
  const today = businessNow(now).date;
  const storeId = await currentStoreId(tx);
  const [saved, orders] = await Promise.all([
    readSchedule(tx, storeId, today),
    readOrders(tx, storeId, today),
  ]);
  const schedule = weekdays
    ? { ...saved, weekdays: new Map(weekdays.map((day) => [day.weekday, day])) }
    : saved;

  return [...placesPerDate(orders, mode)]
    .map(([date, used]) => ({
      date,
      used,
      capacity: dayOf(schedule, date)?.capacity ?? 0,
    }))
    .filter(({ used, capacity }) => used > capacity)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/**
 * The store of the context. Row level security shows only that one; the filter
 * by store in every query below is a second barrier.
 */
export async function currentStoreId(tx: Tx): Promise<string> {
  const stores = await tx.store.findMany({ select: { id: true }, take: 2 });
  if (stores.length !== 1 || !stores[0]) {
    throw new Error("Expected exactly one store in the context");
  }
  return stores[0].id;
}

async function load(tx: Tx, items: SlotItem[], from: string, to: string) {
  const parsed = slotItemsSchema.parse(items);
  const storeId = await currentStoreId(tx);
  const { capacityMode: mode } = await tx.store.findUniqueOrThrow({
    where: { id: storeId },
    select: { capacityMode: true },
  });

  const ids = [...new Set(parsed.map(({ variantId }) => variantId))];
  const variants = await tx.productVariant.findMany({
    where: {
      id: { in: ids },
      storeId,
      active: true,
      product: { active: true },
    },
    select: {
      id: true,
      product: { select: { leadDays: true, agendaWeight: true } },
    },
  });
  if (variants.length !== ids.length) throw new SlotItemError();

  const product = new Map(variants.map(({ id, product }) => [id, product]));
  let leadDays = 0;
  let units = 0;
  for (const { variantId, quantity } of parsed) {
    const { leadDays: days, agendaWeight } = product.get(variantId)!;
    leadDays = Math.max(leadDays, days);
    units += quantity * agendaWeight;
  }

  const [schedule, orders] = await Promise.all([
    readSchedule(tx, storeId, from, to),
    readOrders(tx, storeId, from, to),
  ]);
  return {
    schedule: { ...schedule, used: placesPerDate(orders, mode) },
    order: { leadDays, need: mode === "orders" ? 1 : units },
  };
}

async function readSchedule(
  tx: Tx,
  storeId: string,
  from: string,
  to?: string,
): Promise<Schedule> {
  const [weekdays, exceptions] = await Promise.all([
    tx.storeWeekday.findMany({ where: { storeId } }),
    tx.capacityException.findMany({
      where: { storeId, date: dateRange(from, to) },
    }),
  ]);
  return {
    weekdays: new Map(
      weekdays.map(({ weekday, capacity, opensAt, closesAt }) => [
        weekday,
        {
          capacity,
          opensAt: opensAt && fromDbTime(opensAt),
          closesAt: closesAt && fromDbTime(closesAt),
        },
      ]),
    ),
    exceptions: new Map(
      exceptions.map(({ date, capacity }) => [fromDbDate(date), capacity]),
    ),
    used: new Map(),
  };
}

function readOrders(tx: Tx, storeId: string, from: string, to?: string) {
  return tx.order.findMany({
    where: {
      storeId,
      status: { not: "cancelled" },
      fulfillmentDate: dateRange(from, to),
    },
    select: {
      fulfillmentDate: true,
      items: { select: { quantity: true, agendaWeight: true } },
    },
  });
}

/** Uses the weight copied into the order, so a later change of weight does not count. */
function placesPerDate(
  orders: Awaited<ReturnType<typeof readOrders>>,
  mode: CapacityMode,
): Map<string, number> {
  const used = new Map<string, number>();
  for (const { fulfillmentDate, items } of orders) {
    const date = fromDbDate(fulfillmentDate);
    const places =
      mode === "orders"
        ? 1
        : items.reduce(
            (sum, item) => sum + item.quantity * item.agendaWeight,
            0,
          );
    used.set(date, (used.get(date) ?? 0) + places);
  }
  return used;
}

function dateRange(from: string, to?: string) {
  return { gte: toDbDate(from), ...(to && { lte: toDbDate(to) }) };
}
