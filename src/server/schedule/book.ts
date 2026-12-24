import "server-only";
import { z } from "zod";
import type {
  AppointmentSource,
  AppointmentStatus,
} from "@/generated/prisma/client";
import { businessInstant, businessNow } from "@/lib/business-date";
import { lockStore } from "@/server/store/lock";
import { withUserStore, type Tx } from "@/server/with-store";
import {
  dayOf,
  evaluateSlot,
  startTimes,
  type Unavailable,
} from "./availability";
import { ACTIVE_STATUSES, loadOffer, type Offer } from "./slots";

export type BookError =
  /** `OUTSIDE_HOURS` also covers a time that `freeSlots` never offers. */
  | Unavailable
  | "SLOT_TAKEN"
  /** This professional does not do the procedure, or one of them is inactive. */
  | "NOT_QUALIFIED";

export type BookInput = {
  clientId: string;
  procedureId: string;
  professionalId: string;
  /** ISO, with `Z` or an offset. */
  startsAt: string;
  source: AppointmentSource;
};

export type BookResult =
  | { ok: true; appointmentId: string; startsAt: string; endsAt: string }
  | { ok: false; error: BookError };

export type SetStatusResult =
  { ok: true } | { ok: false; error: "NOT_FOUND" | "NOT_ALLOWED" };

const instant = z.iso.datetime({ offset: true });

/** The same rules as `freeSlots`, except for the other appointments. */
function refusal(
  { schedule, durationMin, stepMin }: Offer,
  startsAt: Date,
  now: Date,
): Unavailable | null {
  const { date, time } = businessNow(startsAt);
  const result = evaluateSlot(schedule, businessNow(now), date, time);
  if (!result.ok) return result.reason;

  const hours = dayOf(schedule, date);
  const offered =
    hours !== null &&
    startTimes(hours, durationMin, stepMin).includes(time) &&
    // Without seconds, which `time` does not show.
    businessInstant(date, time).getTime() === startsAt.getTime();
  return offered ? null : "OUTSIDE_HOURS";
}

/** Books as `pending`. `userId` always comes from `requireUser`. */
export async function book(
  userId: string,
  input: BookInput,
  now: Date = new Date(),
): Promise<BookResult> {
  return withUserStore(userId, async (tx, storeId) => {
    // Before reading, so that nobody takes the time in the middle.
    await lockStore(tx, storeId);
    return bookInTx(tx, storeId, input, now);
  });
}

/**
 * Part of a bigger transaction, which already has the lock of the store. After
 * an error, nothing was written, and `clientId` was not called.
 */
export async function bookInTx(
  tx: Tx,
  storeId: string,
  input: Omit<BookInput, "clientId"> & {
    /** A function creates the client only when the time is free. */
    clientId: string | (() => Promise<string>);
  },
  now: Date,
): Promise<BookResult> {
  const { clientId, procedureId, professionalId, source } = input;
  const startsAt = new Date(instant.parse(input.startsAt));
  const offer = await loadOffer(tx, storeId, { procedureId, professionalId });
  if (!offer) return { ok: false, error: "NOT_QUALIFIED" };

  const error = refusal(offer, startsAt, now);
  if (error) return { ok: false, error };

  const endsAt = new Date(startsAt.getTime() + offer.durationMin * 60_000);
  const taken = await tx.appointment.findFirst({
    where: {
      storeId,
      professionalId,
      status: { in: [...ACTIVE_STATUSES] },
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
    },
    select: { id: true },
  });
  if (taken) return { ok: false, error: "SLOT_TAKEN" };

  const { id } = await tx.appointment.create({
    data: {
      storeId,
      clientId: typeof clientId === "string" ? clientId : await clientId(),
      procedureId,
      professionalId,
      startsAt,
      endsAt,
      source,
    },
    select: { id: true },
  });
  return {
    ok: true,
    appointmentId: id,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
  };
}

/** The statuses that can come before each one. Nothing goes back to `pending`. */
const PREVIOUS: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  pending: [],
  confirmed: ["pending"],
  cancelled: ["pending", "confirmed"],
  missed: ["pending", "confirmed"],
};

/**
 * Nobody misses a time that has not started. `userId` always comes from
 * `requireUser`.
 */
export async function setStatus(
  userId: string,
  appointmentId: string,
  status: AppointmentStatus,
  now: Date = new Date(),
): Promise<SetStatusResult> {
  return withUserStore<SetStatusResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const appointment = await tx.appointment.findFirst({
      where: { id: appointmentId, storeId },
      select: { status: true, startsAt: true },
    });
    if (!appointment) return { ok: false, error: "NOT_FOUND" };
    const isEarly = status === "missed" && appointment.startsAt > now;
    if (isEarly || !PREVIOUS[status].includes(appointment.status)) {
      return { ok: false, error: "NOT_ALLOWED" };
    }
    await tx.appointment.update({
      where: { id: appointmentId },
      data: { status },
    });
    return { ok: true };
  });
}
