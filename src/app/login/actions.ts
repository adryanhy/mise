"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { internalPath } from "@/lib/internal-path";
import { createSessionClient } from "@/server/auth";

export type SignInState = { error: string; email: string } | null;

const credentialsSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
});

export async function signIn(
  _previous: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const credentials = credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (credentials.success) {
    const supabase = await createSessionClient();
    const { error } = await supabase.auth.signInWithPassword(credentials.data);
    if (!error) redirect(internalPath(formData.get("next")));

    // The visitor always gets the same message. The code has no personal data.
    if (error.code !== "invalid_credentials") {
      console.error(`Sign-in failed: ${error.code ?? error.name}`);
    }
  }

  const email = formData.get("email");
  return {
    error: "E-mail ou senha incorretos",
    email: typeof email === "string" ? email.slice(0, 254) : "",
  };
}
