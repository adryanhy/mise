import { createLocalAdminClient } from "../prisma/local-admin.ts";
import { ask } from "./ask.ts";
import { createLocalAuthAdmin } from "./local-supabase.ts";
import { createStoreUser, storeUserSchema } from "./store-user.ts";

// Administrative and local. An argument would stay in the shell history and in
// the process list, so everything is asked on the terminal.
if (process.argv.length > 2) {
  throw new Error("This command takes no arguments");
}
if (!process.stdin.isTTY || !process.stdout.isTTY) {
  throw new Error("Run this command in an interactive terminal");
}

const supabase = createLocalAuthAdmin();
const email = await ask("E-mail: ");
const storeName = await ask("Nome da loja: ");
const password = await ask("Senha (não aparece na tela): ", { hidden: true });
const repeated = await ask("Repita a senha: ", { hidden: true });

const input = storeUserSchema.safeParse({ email, storeName, password });
if (password !== repeated) {
  console.error("As senhas não são iguais");
  process.exitCode = 1;
} else if (!input.success) {
  for (const { message } of input.error.issues) console.error(message);
  process.exitCode = 1;
} else {
  const db = createLocalAdminClient();
  try {
    await createStoreUser(supabase.auth, db, input.data);
    console.log("Usuário e loja criados");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Unknown error");
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
