"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type {
  addressSchema,
  packageSchema,
  procedureSchema,
  professionalSchema,
} from "@/lib/validation/panel";
import { sendReminder as send } from "@/server/agent/reminder";
import { requireAuthor, requireUser } from "@/server/auth";
import * as catalog from "@/server/clinic/catalog";
import * as clinic from "@/server/clinic/edit";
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
  return shown(await resetStore(id));
}

export async function getDayAgenda(date: string) {
  const { id } = await requireUser();
  return agenda.getDayAgenda(id, date);
}

/** For the presentation: what the agent has just booked. */
export async function getNewBooking() {
  const { id } = await requireUser();
  return agenda.getNewBooking(id);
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

/** For the screens that edit: the inactive ones too. */
export async function getEditableCatalog() {
  const { id } = await requireUser();
  return catalog.getEditableCatalog(id);
}

type ProcedureInput = z.input<typeof procedureSchema>;

export async function createProcedure(input: ProcedureInput) {
  const { id } = await requireUser();
  return shown(await clinic.createProcedure(id, input));
}

export async function updateProcedure(
  procedureId: string,
  input: ProcedureInput,
) {
  const { id } = await requireUser();
  return shown(await clinic.updateProcedure(id, procedureId, input));
}

export async function setProcedureActive(procedureId: string, active: boolean) {
  const { id } = await requireUser();
  return shown(await clinic.setProcedureActive(id, procedureId, active));
}

export async function deleteProcedure(procedureId: string) {
  const { id } = await requireUser();
  return shown(await clinic.deleteProcedure(id, procedureId));
}

type ProfessionalInput = z.input<typeof professionalSchema>;

export async function createProfessional(input: ProfessionalInput) {
  const { id } = await requireUser();
  return shown(await clinic.createProfessional(id, input));
}

export async function updateProfessional(
  professionalId: string,
  input: ProfessionalInput,
) {
  const { id } = await requireUser();
  return shown(await clinic.updateProfessional(id, professionalId, input));
}

export async function setProfessionalActive(
  professionalId: string,
  active: boolean,
) {
  const { id } = await requireUser();
  return shown(await clinic.setProfessionalActive(id, professionalId, active));
}

export async function deleteProfessional(professionalId: string) {
  const { id } = await requireUser();
  return shown(await clinic.deleteProfessional(id, professionalId));
}

type PackageInput = z.input<typeof packageSchema>;

export async function createPackage(input: PackageInput) {
  const { id } = await requireUser();
  return shown(await clinic.createPackage(id, input));
}

export async function updatePackage(packageId: string, input: PackageInput) {
  const { id } = await requireUser();
  return shown(await clinic.updatePackage(id, packageId, input));
}

export async function deletePackage(packageId: string) {
  const { id } = await requireUser();
  return shown(await clinic.deletePackage(id, packageId));
}

export async function updateAddress(input: z.input<typeof addressSchema>) {
  const { id } = await requireUser();
  return shown(await clinic.updateAddress(id, input));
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
  return shown(await updateScheduleSettings(id, input));
}

/** After a change of the clinic, every page reads it again. */
function shown<Result extends { ok: boolean }>(result: Result): Result {
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
