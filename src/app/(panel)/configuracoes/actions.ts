"use server";

import { revalidatePath } from "next/cache";
import {
  readStoreSettingsForm,
  toStoreSettingsErrors,
  toStoreSettingsInput,
  type StoreSettingsErrors,
  type StoreSettingsForm,
} from "@/lib/validation/store-settings";
import { requireUser } from "@/server/auth";
import { updateStoreSettings } from "@/server/store/settings";

export type SaveSettingsState =
  | { status: "saved" }
  | { status: "conflict"; values: StoreSettingsForm }
  | {
      status: "invalid";
      values: StoreSettingsForm;
      errors: StoreSettingsErrors;
    }
  | null;

export async function saveSettings(
  _previous: SaveSettingsState,
  formData: FormData,
): Promise<SaveSettingsState> {
  const { id } = await requireUser();
  const values = readStoreSettingsForm(formData);
  const result = await updateStoreSettings(
    id,
    // The server validates it: the browser can send any text.
    toStoreSettingsInput(values) as Parameters<typeof updateStoreSettings>[1],
  );

  if (result.ok) {
    // The name of the store is in the header of every page.
    revalidatePath("/", "layout");
    return { status: "saved" };
  }
  if (result.reason === "CONFLICT") return { status: "conflict", values };
  return {
    status: "invalid",
    values,
    errors: toStoreSettingsErrors(result.issues),
  };
}
