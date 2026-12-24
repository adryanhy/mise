import { z } from "zod";
import { isBusinessDate } from "../business-date";
import { parseCents } from "../money";
import { maxLength, validCharacters } from "./text";

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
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

const MAX_PRICE_CENTS = 10_000_000;

/** A price as the person types it: "150", "150,00", "R$ 1.350,00". */
export const priceSchema = z
  .string()
  .max(30)
  .transform((text) => parseCents(text))
  .pipe(z.number().min(1).max(MAX_PRICE_CENTS));
