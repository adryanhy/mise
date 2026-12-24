import { z } from "zod";
import { maxLength, validCharacters } from "./text";

/** What a client can send in a conversation. */
export const clientMessageSchema = z
  .string()
  .trim()
  .min(1, "Escreva uma mensagem.")
  .refine(...maxLength(500))
  .refine(...validCharacters({ multiline: true }));
