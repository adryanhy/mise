"use server";

import { revalidatePath } from "next/cache";
import type { OverLimitDate } from "@/lib/validation/schedule";
import {
  readConfirmedOverLimit,
  readExceptionForm,
  readScheduleForm,
  toExceptionInput,
  toFormErrors,
  toScheduleInput,
  type ExceptionForm,
  type FormErrors,
  type ScheduleForm,
} from "@/lib/validation/schedule-form";
import { requireUser } from "@/server/auth";
import {
  removeCapacityException,
  setCapacityException,
  updateScheduleSettings,
} from "@/server/schedule/settings";

export type SaveScheduleState =
  | { status: "saved" }
  | { status: "conflict"; values: ScheduleForm }
  | { status: "invalid"; values: ScheduleForm; errors: FormErrors }
  /**
   * The mode changes and dates would stay above the limit. Nothing was saved.
   * `again` tells that the user had confirmed a list that is no longer true.
   */
  | {
      status: "confirm";
      values: ScheduleForm;
      overLimit: OverLimitDate[];
      again: boolean;
    }
  | null;

export async function saveSchedule(
  _previous: SaveScheduleState,
  formData: FormData,
): Promise<SaveScheduleState> {
  const { id } = await requireUser();
  const values = readScheduleForm(formData);
  const confirmed = readConfirmedOverLimit(formData);
  const result = await updateScheduleSettings(
    id,
    // The server validates it: the browser can send any text.
    toScheduleInput(values, confirmed) as Parameters<
      typeof updateScheduleSettings
    >[1],
  );

  if (result.ok) {
    revalidatePath("/capacidade");
    return { status: "saved" };
  }
  switch (result.reason) {
    case "CONFLICT":
      return { status: "conflict", values };
    case "CONFIRM_MODE_CHANGE":
      return {
        status: "confirm",
        values,
        overLimit: result.overLimit,
        again: confirmed !== undefined,
      };
    case "INVALID":
      return {
        status: "invalid",
        values,
        errors: toFormErrors(result.issues),
      };
  }
}

export type ExceptionState =
  | { status: "saved"; date: string }
  | { status: "invalid"; values: ExceptionForm; errors: FormErrors }
  | null;

/** Creates the exception of a date, or replaces the one it has. */
export async function saveException(
  _previous: ExceptionState,
  formData: FormData,
): Promise<ExceptionState> {
  const { id } = await requireUser();
  const values = readExceptionForm(formData);
  const input = toExceptionInput(values);
  const result = await setCapacityException(id, input);

  if (result.ok) {
    revalidatePath("/capacidade");
    return { status: "saved", date: input.date };
  }
  return { status: "invalid", values, errors: toFormErrors(result.issues) };
}

export type RemoveExceptionState =
  { status: "removed" } | { status: "refused"; message: string } | null;

export async function removeException(
  _previous: RemoveExceptionState,
  formData: FormData,
): Promise<RemoveExceptionState> {
  const { id } = await requireUser();
  const date = formData.get("date");
  const result = await removeCapacityException(id, {
    date: typeof date === "string" ? date : "",
  });

  // After a refusal too: the list on the screen may be old.
  revalidatePath("/capacidade");
  if (result.ok) return { status: "removed" };
  return {
    status: "refused",
    message: result.issues[0]?.message ?? "Não foi possível remover.",
  };
}
