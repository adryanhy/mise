import type { Metadata } from "next";
import { connection } from "next/server";
import { AuthScreen } from "../auth-screen";
import { RecoveryForm } from "./recovery-form";

export const metadata: Metadata = { title: "Recuperar a senha | Mise" };

export default async function RecoveryPage() {
  // A static page could stay in a cache.
  await connection();

  return (
    <AuthScreen
      title="Recuperar a senha"
      text="Enviamos um link para o e-mail da sua conta."
    >
      <RecoveryForm />
    </AuthScreen>
  );
}
