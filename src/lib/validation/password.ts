import { z } from "zod";

// bcrypt, used by Supabase Auth, ignores what comes after 72 bytes.
const MAX_BYTES = 72;

/** For a new password. The login accepts any, because it only compares. */
export const newPasswordSchema = z
  .string()
  .min(12, "A senha precisa de pelo menos 12 caracteres")
  .refine(
    (value) => new TextEncoder().encode(value).length <= MAX_BYTES,
    "A senha é longa demais",
  );
