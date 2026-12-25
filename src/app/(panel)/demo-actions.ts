"use server";

import { revalidatePath } from "next/cache";
import { sendReminder as send } from "@/server/agent/reminder";
import { requireAuthor, requireUser } from "@/server/auth";
import * as clinic from "@/server/clinic/edit";
import * as simulation from "@/server/demo/client";
import { resetStore, type ResetDemoResult } from "@/server/demo/reset";
import * as agenda from "@/server/panel/agenda";
import * as conversations from "@/server/panel/conversations";
import { updateScheduleSettings } from "@/server/schedule/settings";

// The contracts are in docs/demo-contracts.md. The browser can send anything to
// an action, whatever the types say: the functions of the server check it all,
// and the session decides the user and the store.

/** Takes nothing from the browser: the session decides the store. */
export async function resetDemo(): Promise<ResetDemoResult> {
  const { id } = await requireUser();
  const result = await resetStore(id);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function getDayAgenda(date: string) {
  const { id } = await requireUser();
  return agenda.getDayAgenda(id, date);
}

export async function listConversations() {
  const { id } = await requireUser();
  return conversations.listConversations(id);
}

export async function countWaiting() {
  const { id } = await requireUser();
  return conversations.countWaiting(id);
}

export async function getConversation(conversationId: string) {
  const { id } = await requireUser();
  return conversations.getConversation(id, conversationId);
}

export async function getClientView(conversationId: string) {
  const { id } = await requireUser();
  return simulation.getClientView(id, conversationId);
}

export async function sendAsClient(
  conversationId: string | null,
  text: string,
) {
  const { id } = await requireUser();
  return simulation.sendAsClient(id, conversationId, text);
}

export async function takeOver(conversationId: string) {
  return conversations.takeOver(await requireAuthor(), conversationId);
}

export async function sendAsReception(conversationId: string, text: string) {
  const author = await requireAuthor();
  return conversations.sendAsReception(author, conversationId, text);
}

export async function handBack(conversationId: string) {
  return conversations.handBack(await requireAuthor(), conversationId);
}

export async function undoHandBack(conversationId: string) {
  return conversations.undoHandBack(await requireAuthor(), conversationId);
}

export async function searchClients(query: string) {
  const { id } = await requireUser();
  return agenda.searchClients(id, query);
}

export async function findFreeSlots(query: {
  procedureId: string;
  professionalId?: string;
  date: string;
}) {
  const { id } = await requireUser();
  return agenda.findFreeSlots(id, query);
}

export async function bookByReception(input: {
  client: { id: string } | { name: string; phone: string };
  procedureId: string;
  professionalId: string;
  startsAt: string;
}) {
  const { id } = await requireUser();
  return agenda.bookByReception(id, input);
}

export async function undoBooking(appointmentId: string) {
  const { id } = await requireUser();
  return agenda.undoBooking(id, appointmentId);
}

export async function markMissed(appointmentId: string) {
  const { id } = await requireUser();
  return agenda.markMissed(id, appointmentId);
}

export async function sendReminder(appointmentId: string) {
  const { id } = await requireUser();
  return send(id, appointmentId);
}

/** Right after a booking: the same as `sendReminder`, with another text. */
export async function sendConfirmation(appointmentId: string) {
  const { id } = await requireUser();
  return send(id, appointmentId, undefined, "confirmation");
}

export async function getClinicInfo() {
  const { id } = await requireUser();
  return clinic.getClinicInfo(id);
}

export async function updatePrice(procedureId: string, price: string) {
  const { id } = await requireUser();
  const result = await clinic.updatePrice(id, procedureId, price);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function updateHours(input: {
  weekdays: {
    weekday: number;
    opensAt: string | null;
    closesAt: string | null;
  }[];
  scheduleUpdatedAt: string;
}) {
  const { id } = await requireUser();
  const result = await updateScheduleSettings(id, input);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
