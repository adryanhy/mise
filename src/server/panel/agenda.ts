import "server-only";
import type {
  AppointmentStatus,
  HandoffReason,
} from "@/generated/prisma/client";
import { addDays, businessInstant, businessNow } from "@/lib/business-date";
import { getTerms } from "@/lib/terms";
import {
  clientSearchSchema,
  dateSchema,
  idSchema,
  receptionBookingSchema,
  slotSearchSchema,
} from "@/lib/validation/panel";
import { forgetOldTalk } from "@/server/demo/cleanup";
import {
  bookInTx,
  setStatus,
  type BookResult,
  type SetStatusResult,
} from "@/server/schedule/book";
import { freeSlots, openDays, type Slot } from "@/server/schedule/slots";
import { lockStore } from "@/server/store/lock";
import { withUserStore } from "@/server/with-store";

const NEW_MS = 30_000;
const UNDO_MS = 10_000;
/** The days that the screen offers, only those when the store opens. */
const DAYS_LISTED = 7;

export type AgendaItem = {
  id: string;
  /** ISO, in UTC, as every instant of these answers. */
  startsAt: string;
  endsAt: string;
  /** `HH:MM` in São Paulo. */
  time: string;
  clientName: string;
  procedure: string;
  professional: string;
  status: AppointmentStatus;
  /** "sessão 4 de 10", with the word of the segment. */
  packageLabel: string | null;
  reminderSentAt: string | null;
  /** Who booked it. An example without an owner counts as the reception. */
  source: "agent" | "reception";
  /** The agent has just booked it. */
  isNew: boolean;
  /** The last conversation of the client. */
  conversationId: string | null;
  /** Only while this conversation waits for the reception. */
  handoffReason: HandoffReason | null;
};

export type DayAgenda = {
  date: string;
  /** From today, `YYYY-MM-DD`. */
  openDays: string[];
  /** Every status, by time. */
  appointments: AgendaItem[];
};

export type NewBooking = { id: string; date: string; time: string };

export type FoundClient = { id: string; name: string; phone: string };

type Invalid = { ok: false; error: "INVALID" };
const INVALID: Invalid = { ok: false, error: "INVALID" };

function packageText(segment: string, label: string | null): string | null {
  const [, n, total] = /^(\d+)\/(\d+)$/.exec(label ?? "") ?? [];
  return n && total ? getTerms(segment).t("sessao_de", { n, total }) : label;
}

/** `userId` always comes from `requireUser`, here and in the functions below. */
export async function getDayAgenda(
  userId: string,
  date: unknown,
  now: Date = new Date(),
): Promise<({ ok: true } & DayAgenda) | Invalid> {
  const day = dateSchema.safeParse(date);
  if (!day.success) return INVALID;

  const appointments = await withUserStore(userId, async (tx, storeId) => {
    await forgetOldTalk(tx, storeId, now);
    const { segment } = await tx.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { segment: true },
    });
    const rows = await tx.appointment.findMany({
      where: {
        storeId,
        startsAt: {
          gte: businessInstant(day.data, "00:00"),
          lt: businessInstant(addDays(day.data, 1), "00:00"),
        },
      },
      select: {
        id: true,
        clientId: true,
        startsAt: true,
        endsAt: true,
        status: true,
        source: true,
        packageLabel: true,
        reminderSentAt: true,
        createdAt: true,
        client: { select: { name: true } },
        offer: {
          select: {
            procedure: { select: { name: true } },
            professional: { select: { name: true } },
          },
        },
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    });
    const conversations = await tx.conversation.findMany({
      where: { storeId, clientId: { in: rows.map((row) => row.clientId) } },
      select: { id: true, clientId: true, state: true, handoffReason: true },
      // The last one of each client stays in the map.
      orderBy: { lastMessageAt: "asc" },
    });
    const lastOf = new Map(conversations.map((row) => [row.clientId, row]));

    return rows.map((row): AgendaItem => {
      const conversation = lastOf.get(row.clientId);
      const age = now.getTime() - row.createdAt.getTime();
      return {
        id: row.id,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt.toISOString(),
        time: businessNow(row.startsAt).time,
        clientName: row.client.name,
        procedure: row.offer.procedure.name,
        professional: row.offer.professional.name,
        status: row.status,
        packageLabel: packageText(segment, row.packageLabel),
        reminderSentAt: row.reminderSentAt?.toISOString() ?? null,
        source: row.source === "agent" ? "agent" : "reception",
        isNew: row.source === "agent" && age < NEW_MS,
        conversationId: conversation?.id ?? null,
        handoffReason:
          conversation?.state === "needs_reception"
            ? conversation.handoffReason
            : null,
      };
    });
  });
  const today = businessNow(now).date;
  return {
    ok: true,
    date: day.data,
    openDays: await openDays(userId, today, DAYS_LISTED),
    appointments,
  };
}

/** The last one that the agent booked, while it is new. */
export async function getNewBooking(
  userId: string,
  now: Date = new Date(),
): Promise<NewBooking | null> {
  const booked = await withUserStore(userId, (tx, storeId) =>
    tx.appointment.findFirst({
      where: {
        storeId,
        source: "agent",
        status: { in: ["pending", "confirmed"] },
        createdAt: { gt: new Date(now.getTime() - NEW_MS) },
      },
      select: { id: true, startsAt: true },
      orderBy: { createdAt: "desc" },
    }),
  );
  return booked && { id: booked.id, ...businessNow(booked.startsAt) };
}

/** By a part of the name or of the phone, as it was typed. The first 10. */
export async function searchClients(
  userId: string,
  query: unknown,
  now: Date = new Date(),
): Promise<{ ok: true; clients: FoundClient[] } | Invalid> {
  const text = clientSearchSchema.safeParse(query);
  if (!text.success) return INVALID;
  // Without it, "%" and "_" match anything.
  const contains = text.data.replace(/[\\%_]/g, "\\$&");
  const clients = await withUserStore(userId, async (tx, storeId) => {
    await forgetOldTalk(tx, storeId, now);
    return tx.client.findMany({
      where: {
        storeId,
        OR: [
          { name: { contains, mode: "insensitive" } },
          { phone: { contains } },
        ],
      },
      select: { id: true, name: true, phone: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 10,
    });
  });
  return { ok: true, clients };
}

export async function findFreeSlots(
  userId: string,
  query: unknown,
  now: Date = new Date(),
): Promise<{ ok: true; slots: Slot[] } | Invalid> {
  const parsed = slotSearchSchema.safeParse(query);
  if (!parsed.success) return INVALID;
  return { ok: true, slots: await freeSlots(userId, parsed.data, now) };
}

/** A new client is only saved together with the booking. */
export async function bookByReception(
  userId: string,
  input: unknown,
  now: Date = new Date(),
): Promise<BookResult | { ok: false; error: "INVALID" | "NOT_FOUND" }> {
  const parsed = receptionBookingSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  const { client, ...booking } = parsed.data;

  return withUserStore(userId, async (tx, storeId) => {
    // Before reading, so that nobody takes the time in the middle.
    await lockStore(tx, storeId);
    if ("id" in client) {
      const where = { id: client.id, storeId };
      const found = await tx.client.findFirst({ where, select: { id: true } });
      if (!found) return { ok: false, error: "NOT_FOUND" };
    }
    const clientId =
      "id" in client
        ? client.id
        : async () => {
            const { id } = await tx.client.create({
              data: { storeId, ...client },
              select: { id: true },
            });
            return id;
          };
    const source = "reception";
    return bookInTx(tx, storeId, { ...booking, clientId, source }, now);
  });
}

/**
 * Erases a booking that the reception has just made. The policy of the database
 * asks for the same, but a demo store has another one that allows more. After
 * the reminder the client already knows about it, so it can only be cancelled.
 * A client saved together with the booking goes too.
 */
export async function undoBooking(
  userId: string,
  appointmentId: unknown,
  now: Date = new Date(),
): Promise<SetStatusResult> {
  const id = idSchema.safeParse(appointmentId);
  if (!id.success) return { ok: false, error: "NOT_FOUND" };
  return withUserStore<SetStatusResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const where = { id: id.data, storeId };
    const found = await tx.appointment.findFirst({
      where,
      select: { clientId: true },
    });
    if (!found) return { ok: false, error: "NOT_FOUND" };
    const createdAt = { gt: new Date(now.getTime() - UNDO_MS), lte: now };
    const { count } = await tx.appointment.deleteMany({
      where: {
        ...where,
        source: "reception",
        status: "pending",
        reminderSentAt: null,
        createdAt,
      },
    });
    if (count !== 1) return { ok: false, error: "NOT_ALLOWED" };
    await tx.client.deleteMany({
      where: {
        id: found.clientId,
        storeId,
        createdAt,
        appointments: { none: {} },
        conversations: { none: {} },
      },
    });
    return { ok: true };
  });
}

/** Only after the time started. */
export async function markMissed(
  userId: string,
  appointmentId: unknown,
  now: Date = new Date(),
): Promise<SetStatusResult> {
  const id = idSchema.safeParse(appointmentId);
  if (!id.success) return { ok: false, error: "NOT_FOUND" };
  return setStatus(userId, id.data, "missed", now);
}
