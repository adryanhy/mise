import { z } from "zod";
import { maxLength, validCharacters } from "./text";

const NAME = "Informe o nome da loja.";

/** The same rules on the screen and on the server. Unknown fields are dropped. */
export const storeSettingsSchema = z.object({
  name: z
    .string(NAME)
    .trim()
    .min(1, NAME)
    .refine(...maxLength(80))
    .refine(...validCharacters()),
  /** Version that the user saw. */
  updatedAt: z.iso.datetime("Recarregue a página e tente de novo."),
});

/** Also what the form shows and sends: every field is text. */
export type StoreSettings = z.output<typeof storeSettingsSchema>;

export type StoreSettingsErrors = Partial<StoreSettings>;

export function readStoreSettingsForm(formData: FormData): StoreSettings {
  const read = (field: string) => {
    const value = formData.get(field);
    return typeof value === "string" ? value : "";
  };
  return { name: read("name"), updatedAt: read("updatedAt") };
}

/** The first message of each field. */
export function toStoreSettingsErrors(
  issues: readonly { path: PropertyKey[]; message: string }[],
): StoreSettingsErrors {
  const errors: Record<string, string> = {};
  for (const { path, message } of issues) errors[String(path[0])] ??= message;
  return errors;
}
