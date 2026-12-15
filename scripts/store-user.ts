import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { PrismaClient } from "../src/generated/prisma/client.ts";
import { validCharacters } from "../src/lib/validation/text.ts";

export const storeUserSchema = z.object({
  email: z.string().trim().pipe(z.email("E-mail inválido")),
  storeName: z
    .string()
    .trim()
    .min(1, "Informe o nome da loja")
    .max(80, "O nome da loja aceita até 80 caracteres")
    .refine(...validCharacters()),
  // bcrypt, used by Supabase Auth, ignores what comes after 72 bytes.
  password: z
    .string()
    .min(12, "A senha precisa de pelo menos 12 caracteres")
    .refine(
      (value) => Buffer.byteLength(value) <= 72,
      "A senha é longa demais",
    ),
});

export type StoreUser = z.infer<typeof storeUserSchema>;

/** Creates the user, the store and the link between them, or nothing at all. */
export async function createStoreUser(
  auth: SupabaseClient["auth"],
  db: PrismaClient,
  input: StoreUser,
): Promise<{ userId: string; storeId: string }> {
  const { email, storeName, password } = storeUserSchema.parse(input);
  const { data, error } = await auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw new Error(`User not created: ${error.code ?? error.name}`);

  const userId = data.user.id;
  try {
    const store = await db.store.create({
      data: { name: storeName, members: { create: { userId } } },
      select: { id: true },
    });
    return { userId, storeId: store.id };
  } catch (cause) {
    // The two databases share no transaction.
    const { error: undoError } = await auth.admin.deleteUser(userId);
    throw new Error(
      undoError
        ? `Store not created, and user ${userId} was left without a store`
        : "Store not created. The user was removed",
      { cause },
    );
  }
}
