import "server-only";
import { z } from "zod";
import type { AppointmentStatus } from "@/generated/prisma/client";
import { businessNow } from "@/lib/business-date";
import { ACTIVE_STATUSES } from "@/server/schedule/slots";
import { lockStore } from "@/server/store/lock";
import { withUserStore, type Tx } from "@/server/with-store";
import type { Choice } from "./confirmation";
import { dayLabel, describeBooking } from "./dates";
import { addMessage } from "./messages";

export type Booked = {
  date: string;
  time: string;
  procedure: string;
  status: AppointmentStatus;
  summary: string;
};

/** The appointment that waits for an answer of the client. */
export type Reminder = Choice & { appointmentId: string; summary: string };

export type SendReminderResult =
  { ok: true } | { ok: false; error: "NOT_PENDING" | "NOT_FOUND" };

const select = {
  id: true,
  clientId: true,
  status: true,
  startsAt: true,
  reminderSentAt: true,
  offer: {
    select: {
      procedure: { select: { name: true } },
      professional: { select: { name: true } },
    },
  },
} as const;

function describe(startsAt: Date, procedure: string, professional: string) {
  const { date, time } = businessNow(startsAt);
  const choice = { procedure, professional, date, time };
  return { ...choice, summary: describeBooking(choice) };
}

/** The day before the appointment, or right after the reception booked it. */
export type ReminderKind = "reminder" | "confirmation";

/** `wasAnswered` must find the question in both, or a "sim" changes nothing. */
function reminderText(
  kind: ReminderKind,
  booking: ReturnType<typeof describe>,
): string {
  const { procedure, professional, date, time, summary } = booking;
  return kind === "confirmation"
    ? `Oi! Reservei seu horário: ${procedure} com ${professional}, ${dayLabel(date)} às ${time}. Para confirmar, é só responder "sim".`
    : `Olá! Passando para lembrar do seu horário. Posso confirmar ${summary}?`;
}

/**
 * Asks the client to confirm an appointment, in the last conversation or in a
 * new one. Only for a pending one that has not started. A second call changes
 * nothing, whatever the `kind`, which only changes the text. `userId` always comes from `requireUser`.
 */
export async function sendReminder(
  userId: string,
  appointmentId: string,
  now: Date = new Date(),
  kind: ReminderKind = "reminder",
): Promise<SendReminderResult> {
  if (!z.uuid().safeParse(appointmentId).success) {
    return { ok: false, error: "NOT_FOUND" };
  }
  return withUserStore<SendReminderResult>(userId, async (tx, storeId) => {
    // Before reading, so that two calls at once do not both send.
    await lockStore(tx, storeId);
    const appointment = await tx.appointment.findFirst({
      where: { id: appointmentId, storeId },
      select,
    });
    if (!appointment) return { ok: false, error: "NOT_FOUND" };
    const { clientId, status, startsAt, reminderSentAt, offer } = appointment;
    if (status !== "pending" || startsAt <= now) {
      return { ok: false, error: "NOT_PENDING" };
    }
    if (reminderSentAt) return { ok: true };

    const conversation =
      (await tx.conversation.findFirst({
        where: { storeId, clientId },
        select: { id: true },
        orderBy: { lastMessageAt: "desc" },
      })) ??
      (await tx.conversation.create({
        data: { storeId, clientId, lastMessageAt: now },
        select: { id: true },
      }));
    const booking = describe(
      startsAt,
      offer.procedure.name,
      offer.professional.name,
    );
    const lastMessageAt = await addMessage(
      tx,
      {
        storeId,
        conversationId: conversation.id,
        author: "agent",
        body: reminderText(kind, booking),
      },
      now,
    );
    await tx.conversation.update({
      where: { id: conversation.id },
      data: { lastMessageAt },
    });
    await tx.appointment.update({
      where: { id: appointmentId },
      data: { reminderSentAt: now },
    });
    return { ok: true };
  });
}

/** Only the last reminder counts, and only while its appointment is pending. */
export async function findReminder(
  tx: Tx,
  storeId: string,
  clientId: string,
  now: Date,
): Promise<Reminder | null> {
  const last = await tx.appointment.findFirst({
    where: { storeId, clientId, reminderSentAt: { not: null } },
    select,
    orderBy: [{ reminderSentAt: "desc" }, { id: "asc" }],
  });
  if (last?.status !== "pending" || last.startsAt <= now) return null;
  const { procedure, professional } = last.offer;
  return {
    appointmentId: last.id,
    otherProfessionals: [],
    ...describe(last.startsAt, procedure.name, professional.name),
  };
}

/** What the client already has in the schedule, the next one first. */
export async function listBooked(
  tx: Tx,
  storeId: string,
  clientId: string,
  now: Date,
): Promise<Booked[]> {
  const rows = await tx.appointment.findMany({
    where: {
      storeId,
      clientId,
      status: { in: [...ACTIVE_STATUSES] },
      startsAt: { gt: now },
    },
    select,
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    take: 5,
  });
  return rows.map(({ startsAt, status, offer }) => ({
    ...describe(startsAt, offer.procedure.name, offer.professional.name),
    status,
  }));
}

/**
 * Saves the answer of the client to `reminder`. False when it does not wait for
 * one any more. The transaction already has the lock of the store.
 */
export async function answerReminder(
  tx: Tx,
  storeId: string,
  clientId: string,
  { appointmentId }: Reminder,
  status: "confirmed" | "cancelled",
  now: Date,
): Promise<boolean> {
  const current = await findReminder(tx, storeId, clientId, now);
  if (current?.appointmentId !== appointmentId) return false;
  await tx.appointment.update({
    where: { id: appointmentId },
    data: { status },
  });
  return true;
}
