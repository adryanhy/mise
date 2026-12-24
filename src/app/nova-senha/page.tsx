import type { Metadata } from "next";
import { connection } from "next/server";
import { AuthScreen } from "../auth-screen";
import { NewPasswordForm } from "./new-password-form";

export const metadata: Metadata = { title: "Nova senha | Mise" };

export default async function NewPasswordPage() {
  // A static page could stay in a cache.
  await connection();

  return (
    <AuthScreen title="Criar nova senha">
      <NewPasswordForm />
    </AuthScreen>
  );
}
