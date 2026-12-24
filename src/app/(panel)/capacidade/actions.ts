"use server";

import { revalidatePath } from "next/cache";
import {
  readScheduleForm,
  toFormErrors,
  toScheduleInput,
  type FormErrors,
  type ScheduleForm,
} from "@/lib/validation/schedule-form";
import { requireUser } from "@/server/auth";
import { updateScheduleSettings } from "@/server/schedule/settings";

export type SaveScheduleState =
  | { status: "saved" }
  | { status: "conflict"; values: ScheduleForm }
  | { status: "invalid"; values: ScheduleForm; errors: FormErrors }
  | null;

export async function saveSchedule(
  _previous: SaveScheduleState,
  formData: FormData,
): Promise<SaveScheduleState> {
  const { id } = await requireUser();
  const values = readScheduleForm(formData);
  // The server validates it: the browser can send any text.
  const result = await updateScheduleSettings(id, toScheduleInput(values));

  if (result.ok) {
    revalidatePath("/capacidade");
    return { status: "saved" };
  }
  if (result.reason === "CONFLICT") return { status: "conflict", values };
  return { status: "invalid", values, errors: toFormErrors(result.issues) };
}
