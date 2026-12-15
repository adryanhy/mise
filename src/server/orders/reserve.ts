import "server-only";
import { z } from "zod";
import {
  addDays,
  businessNow,
  fromDbDate,
  fromDbTime,
  isBusinessTime,
} from "@/lib/business-date";
import { businessDateSchema } from "@/lib/validation/schedule";
import {
  checkSlot,
  currentStoreId,
  findNextDate,
  SEARCH_DAYS,
  slotItemsSchema,
  type SlotItem,
  type Unavailable,
} from "@/server/schedule/availability";
import { lockStore } from "@/server/store/lock";
import { withUserStore, type Tx } from "@/server/with-store";

/** The largest value of an `int` column in PostgreSQL. */
const MAX_INT = 2_147_483_647;

export const reserveInputSchema = z.object({
  /** Identifies the acceptance of one version of the summary. */
  acceptanceKey: z.string().min(1).max(200),
  items: slotItemsSchema,
  date: businessDateSchema,
  time: z.string().refine(isBusinessTime),
  type: z.enum(["pickup", "delivery"]),
  /** The total that the customer saw. Only compared, never stored. */
  expectedTotalCents: z.int().min(0).max(MAX_INT),
});

export type ReserveInput = z.input<typeof reserveInputSchema>;

export type ReserveResult =
  | { ok: true; orderId: string; created: boolean }
  | {
      ok: false;
      /** `TOO_FAR`: after today + 90 days, in São Paulo. */
      reason: Unavailable | "TOO_FAR";
      next: { date: string } | null;
    }
  | {
      ok: false;
      reason:
        | "PRICE_CHANGED"
        | "ITEM_UNAVAILABLE"
        | "DELIVERY_UNAVAILABLE"
        | "KEY_REUSED";
    };

/** Another write held the store for too long. Nothing was written: try again. */
export class ReservationBusyError extends Error {
  constructor(options?: { cause: unknown }) {
    super("The store is busy, try again", options);
    this.name = "ReservationBusyError";
  }
}

/** How long a reservation waits for the store lock. */
export const LOCK_TIMEOUT_MS = 5_000;

/**
 * Creates an order, or returns the one of the same acceptance. The only function
 * that creates orders. `userId` always comes from `requireUser`.
 */
export async function reserveOrder(
  userId: string,
  input: ReserveInput,
  now: Date = new Date(),
): Promise<ReserveResult> {
  // Invalid input throws before any transaction.
  const data = reserveInputSchema.parse(input);
  try {
    return await withUserStore(
      userId,
      async (tx, storeId) => {
        // A constant: the lock fails first, before the transaction times out.
        await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
        return reserveInStore(tx, storeId, data, now);
      },
      // Longer than the lock timeout, so a long wait ends as a busy store.
      { maxWait: LOCK_TIMEOUT_MS, timeout: 2 * LOCK_TIMEOUT_MS },
    );
  } catch (error) {
    if (isBusy(error)) throw new ReservationBusyError({ cause: error });
    throw error;
  }
}

/**
 * The reservation itself. It opens neither a context nor a transaction: the
 * caller opens both, and `storeId` must be the store of that context. Locks the
 * store first and only then reads limits, prices and orders, so that two
 * reservations never take the same place.
 */
export async function reserveInStore(
  tx: Tx,
  storeId: string,
  input: ReserveInput,
  now: Date = new Date(),
): Promise<ReserveResult> {
  const data = reserveInputSchema.parse(input);
  if ((await currentStoreId(tx)) !== storeId) {
    throw new Error("The store is not the one of the context");
  }
  await lockStore(tx, storeId);

  const items = sumByVariant(data.items);
  const existing = await findByKey(tx, storeId, data.acceptanceKey);
  if (existing) return sameAcceptance(existing, data, items);

  const store = await tx.store.findUniqueOrThrow({
    where: { id: storeId },
    select: { depositBps: true, deliveryFeeCents: true },
  });
  const variants = await tx.productVariant.findMany({
    where: {
      id: { in: [...items.keys()] },
      storeId,
      active: true,
      product: { active: true },
    },
    select: {
      id: true,
      name: true,
      priceCents: true,
      product: {
        select: { name: true, agendaWeight: true, allowsDelivery: true },
      },
    },
  });
  if (variants.length !== items.size) {
    return { ok: false, reason: "ITEM_UNAVAILABLE" };
  }

  let feeCents = 0;
  if (data.type === "delivery") {
    const delivers = variants.every(({ product }) => product.allowsDelivery);
    if (store.deliveryFeeCents === null || !delivers) {
      return { ok: false, reason: "DELIVERY_UNAVAILABLE" };
    }
    feeCents = store.deliveryFeeCents;
  }

  // In bigint, so that a large order cannot lose precision.
  const totalCents = variants.reduce(
    (sum, { id, priceCents }) =>
      sum + BigInt(priceCents) * BigInt(items.get(id)!),
    BigInt(feeCents),
  );
  // The expected total fits in an int, so an equal total also fits.
  if (totalCents !== BigInt(data.expectedTotalCents)) {
    return { ok: false, reason: "PRICE_CHANGED" };
  }

  const slotItems = [...items].map(([variantId, quantity]) => ({
    variantId,
    quantity,
  }));
  const today = businessNow(now).date;
  if (data.date > addDays(today, SEARCH_DAYS)) {
    return { ok: false, reason: "TOO_FAR", next: await next(today) };
  }
  const slot = await checkSlot(tx, slotItems, data.date, data.time, now);
  if (!slot.ok) {
    return { ok: false, reason: slot.reason, next: await next(data.date) };
  }

  const total = Number(totalCents);
  const deposit = depositCents(total, store.depositBps);
  // ON CONFLICT is a second barrier: the lock already serializes the same key.
  const [created] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO app."order" (
      store_id, fulfillment_date, fulfillment_time, fulfillment_type,
      delivery_fee_cents, total_cents, deposit_cents, acceptance_key
    ) VALUES (
      ${storeId}::uuid, ${data.date}::date, ${data.time}::time,
      ${data.type}::app.fulfillment_type, ${feeCents}, ${total}, ${deposit},
      ${data.acceptanceKey}
    )
    ON CONFLICT (store_id, acceptance_key) DO NOTHING
    RETURNING id
  `;
  if (!created) {
    const other = await findByKey(tx, storeId, data.acceptanceKey);
    if (!other) throw new Error("The order of the acceptance key is missing");
    return sameAcceptance(other, data, items);
  }

  // Copies of name, price and weight: later changes never alter the order.
  await tx.orderItem.createMany({
    data: variants.map(({ id, name, priceCents, product }) => ({
      storeId,
      orderId: created.id,
      variantId: id,
      quantity: items.get(id)!,
      productName: product.name,
      variantName: name,
      unitPriceCents: priceCents,
      agendaWeight: product.agendaWeight,
    })),
  });
  return { ok: true, orderId: created.id, created: true };

  async function next(from: string) {
    const found = await findNextDate(tx, slotItems, from, now);
    return "date" in found ? { date: found.date } : null;
  }
}

/** Total × basis points ÷ 10000, with half a cent rounded up, in integers. */
export function depositCents(totalCents: number, depositBps: number): number {
  return Number((BigInt(totalCents) * BigInt(depositBps) + 5000n) / 10000n);
}

/** The same variant twice in the list counts once, with the quantities added. */
function sumByVariant(items: SlotItem[]): Map<string, number> {
  const sum = new Map<string, number>();
  for (const { variantId, quantity } of items) {
    sum.set(variantId, (sum.get(variantId) ?? 0) + quantity);
  }
  return sum;
}

function findByKey(tx: Tx, storeId: string, acceptanceKey: string) {
  return tx.order.findUnique({
    where: { storeId_acceptanceKey: { storeId, acceptanceKey } },
    select: {
      id: true,
      fulfillmentDate: true,
      fulfillmentTime: true,
      fulfillmentType: true,
      items: { select: { variantId: true, quantity: true } },
    },
  });
}

/**
 * The key identifies one acceptance: with the same items, date, time and type it
 * returns that order, even cancelled. The expected total does not count.
 */
function sameAcceptance(
  order: NonNullable<Awaited<ReturnType<typeof findByKey>>>,
  data: z.output<typeof reserveInputSchema>,
  items: Map<string, number>,
): ReserveResult {
  const same =
    fromDbDate(order.fulfillmentDate) === data.date &&
    fromDbTime(order.fulfillmentTime) === data.time &&
    order.fulfillmentType === data.type &&
    order.items.length === items.size &&
    order.items.every(
      ({ variantId, quantity }) => items.get(variantId) === quantity,
    );
  return same
    ? { ok: true, orderId: order.id, created: false }
    : { ok: false, reason: "KEY_REUSED" };
}

/** A lock timeout (55P03), or no connection for the transaction in time. */
function isBusy(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { code, meta } = error as { code?: unknown; meta?: unknown };
  if (code === "P2028") return true;
  return /\b55P03\b|lock timeout/.test(
    `${error.message} ${JSON.stringify(meta ?? {})}`,
  );
}
