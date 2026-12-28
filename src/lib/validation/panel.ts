import { z } from "zod";
import { isBusinessDate } from "../business-date";
import { parseCents } from "../money";
import { maxLength, validCharacters } from "./text";

/** The first message of each field, under the name that the input has. */
export type FieldErrors = Partial<Record<string, string>>;

export function toFieldErrors({ issues }: z.ZodError): FieldErrors {
  const fields: FieldErrors = {};
  for (const { path, message } of issues) {
    fields[String(path[0] ?? "form")] ??= message;
  }
  return fields;
}

const line = (max: number, emptyMessage?: string) =>
  z
    .string(emptyMessage)
    .trim()
    .min(1, emptyMessage)
    .refine(...maxLength(max))
    .refine(...validCharacters());

export const idSchema = z.uuid();

/** Before the year 2100, so that the days after it still have 4 digits. */
export const dateSchema = z
  .string()
  .refine((value) => isBusinessDate(value) && /^20/.test(value));

/** What the reception can send in a conversation. */
export const receptionMessageSchema = z
  .string()
  .trim()
  .min(1, "Escreva uma mensagem.")
  .refine(...maxLength(1000))
  .refine(...validCharacters({ multiline: true }));

/** Who signs a message of the reception. */
export const authorNameSchema = line(80);

export const clientSearchSchema = z
  .string()
  .trim()
  .refine(...maxLength(80))
  .refine(...validCharacters());

export const newClientSchema = z.strictObject({
  name: line(80),
  phone: z
    .string()
    .trim()
    .regex(/^[\d ()+-]{8,20}$/)
    .refine((value) => /(?:\D*\d){8}/.test(value)),
});

export const receptionBookingSchema = z.object({
  client: z.union([z.strictObject({ id: idSchema }), newClientSchema]),
  procedureId: idSchema,
  professionalId: idSchema,
  startsAt: z.iso.datetime({ offset: true }),
});

export const slotSearchSchema = z.object({
  procedureId: idSchema,
  professionalId: idSchema.optional(),
  date: dateSchema,
});

const MIN_PRICE_CENTS = 100;
const MAX_PRICE_CENTS = 9_999_999;
export const PRICE_ERROR = "Digite um preço de R$ 1,00 a R$ 99.999,99.";

/** A price as the person types it: "150", "150,00", "R$ 1.350,00". */
export const priceSchema = z
  .string(PRICE_ERROR)
  .max(30, PRICE_ERROR)
  .transform((text) => parseCents(text))
  .pipe(
    z
      .number(PRICE_ERROR)
      .min(MIN_PRICE_CENTS, PRICE_ERROR)
      .max(MAX_PRICE_CENTS, PRICE_ERROR),
  );

const catalogNameSchema = line(60, "Digite o nome.");

/** A field without a number, or with something else. */
const NO_DURATION = "Digite a duração em minutos.";
const DURATION_ERROR = "Use de 5 a 480 minutos, de 5 em 5.";
/** For a professional who is active. */
export const NO_PROCEDURE = "Marque pelo menos 1 procedimento.";
export const NO_PACKAGE_PROCEDURE = "Escolha um procedimento.";
const NO_SESSIONS = "Digite o número de sessões.";
const SESSIONS_ERROR = "Use de 2 a 50 sessões.";

/** Each id once. */
const idListSchema = z
  .array(idSchema)
  .max(200)
  .transform((ids) => [...new Set(ids)]);

export const procedureSchema = z.strictObject({
  name: catalogNameSchema,
  /** The database has the same limits. */
  durationMin: z
    .number(NO_DURATION)
    .min(5, DURATION_ERROR)
    .max(480, DURATION_ERROR)
    .multipleOf(5, DURATION_ERROR),
  price: priceSchema,
  /** Who does it. Empty: it cannot be booked. */
  professionalIds: idListSchema,
});

export const professionalSchema = z.strictObject({
  name: catalogNameSchema,
  /** Optional: empty, as the database keeps it. */
  roleLabel: z
    .string()
    .trim()
    .refine(...maxLength(40))
    .refine(...validCharacters()),
  procedureIds: idListSchema,
});

export const packageSchema = z.strictObject({
  name: catalogNameSchema,
  procedureId: z.uuid(NO_PACKAGE_PROCEDURE),
  sessionsTotal: z
    .number(NO_SESSIONS)
    .int(SESSIONS_ERROR)
    .min(2, SESSIONS_ERROR)
    .max(50, SESSIONS_ERROR),
  price: priceSchema,
});

/** An empty text becomes null, as the database keeps it. */
const optionalLine = (max: number) =>
  z
    .string()
    .trim()
    .refine(...maxLength(max))
    .refine(...validCharacters())
    .transform((text) => text || null);

export const addressSchema = z.strictObject({
  addressLine: line(120, "Digite a rua e o número."),
  addressDistrict: optionalLine(60),
  addressReference: optionalLine(120),
});
