import { z } from "zod";
import { parseCents } from "../money";
import { normalizePixKey, PIX_KEY_TYPES, type PixKeyType } from "../pix-key";

const PIX_KEY_ERRORS: Record<PixKeyType, string> = {
  cpf: "Informe um CPF válido, com 11 números.",
  cnpj: "Informe um CNPJ válido, com 14 caracteres.",
  email: "Informe um e-mail válido, com até 77 caracteres.",
  phone: "Informe um celular com DDD, como (11) 91234-5678.",
  random: "Informe a chave aleatória completa, com 36 caracteres.",
};

// Counts characters as PostgreSQL does, and not UTF-16 units.
const text = (max: number, required: string) =>
  z
    .string(required)
    .trim()
    .min(1, required)
    .refine((value) => [...value].length <= max, `Use até ${max} caracteres.`);

const INVALID_CHARACTERS = "Remova os caracteres inválidos.";
const DEPOSIT = "Informe um percentual de 0 a 100, como 50 ou 33,5.";
const DELIVERY_FEE = "Informe um valor de R$ 0,00 a R$ 1.000,00, como 12,50.";

const pixKeyFields = z.object({
  pixKeyType: z.enum(PIX_KEY_TYPES, "Escolha o tipo da chave Pix."),
  pixKey: z
    .string("Informe a chave Pix.")
    .trim()
    .min(1, "Informe a chave Pix."),
});

/** The same rules on the screen and on the server. Unknown fields are dropped. */
export const storeSettingsSchema = z
  .object({
    name: text(80, "Informe o nome da loja.").regex(
      /^[^\p{Cc}\p{Cs}]*$/u,
      INVALID_CHARACTERS,
    ),
    ...pixKeyFields.shape,
    depositBps: z.int(DEPOSIT).min(0, DEPOSIT).max(10_000, DEPOSIT),
    /** Null means that no fee is set, so the store does not deliver. */
    deliveryFeeCents: z
      .int(DELIVERY_FEE)
      .min(0, DELIVERY_FEE)
      .max(100_000, DELIVERY_FEE)
      .nullable(),
    cancellationPolicy: z
      .string("Informe a política de cancelamento.")
      .overwrite((value) => value.replace(/\r\n?/g, "\n"))
      .pipe(
        text(1000, "Informe a política de cancelamento.").refine(
          (value) => !/[\p{Cc}\p{Cs}]/u.test(value.replace(/[\n\t]/g, "")),
          INVALID_CHARACTERS,
        ),
      ),
    /** Version that the user saw. */
    updatedAt: z.iso.datetime("Recarregue a página e tente de novo."),
  })
  .refine(
    ({ pixKeyType, pixKey }) => normalizePixKey(pixKeyType, pixKey) !== null,
    {
      path: ["pixKey"],
      error: ({ input }) =>
        PIX_KEY_ERRORS[(input as { pixKeyType: PixKeyType }).pixKeyType],
      // Also runs when another field is wrong, to show every problem at once.
      when: ({ value }) => pixKeyFields.safeParse(value).success,
    },
  )
  .transform((settings) => ({
    ...settings,
    pixKey:
      normalizePixKey(settings.pixKeyType, settings.pixKey) ?? settings.pixKey,
  }));

export type StoreSettings = z.output<typeof storeSettingsSchema>;

const FORM_FIELDS = [
  "name",
  "pixKeyType",
  "pixKey",
  "deposit",
  "deliveryFee",
  "cancellationPolicy",
  "updatedAt",
] as const;

/** What the user typed, as text. */
export type StoreSettingsForm = Record<(typeof FORM_FIELDS)[number], string>;

export type StoreSettingsErrors = Partial<StoreSettingsForm>;

export function readStoreSettingsForm(formData: FormData): StoreSettingsForm {
  const read = (field: string) => {
    const value = formData.get(field);
    return typeof value === "string" ? value : "";
  };
  return Object.fromEntries(
    FORM_FIELDS.map((field) => [field, read(field)]),
  ) as StoreSettingsForm;
}

/** Turns the text of the form into the input of `storeSettingsSchema`. */
export function toStoreSettingsInput({
  deposit,
  deliveryFee,
  ...fields
}: StoreSettingsForm) {
  return {
    ...fields,
    // NaN is not valid in the schema, which has the message of the field.
    // A percentage in basis points has two decimals, as an amount in cents.
    depositBps: parseCents(deposit.replace(/\s*%\s*$/, "")) ?? NaN,
    deliveryFeeCents: deliveryFee.trim()
      ? (parseCents(deliveryFee) ?? NaN)
      : null,
  };
}

/** The first message of each field, under the name that the form uses. */
export function toStoreSettingsErrors(
  issues: readonly { path: PropertyKey[]; message: string }[],
): StoreSettingsErrors {
  const formField: Record<string, string> = {
    depositBps: "deposit",
    deliveryFeeCents: "deliveryFee",
  };
  const errors: Record<string, string> = {};
  for (const { path, message } of issues) {
    const field = String(path[0]);
    errors[formField[field] ?? field] ??= message;
  }
  return errors;
}
