import type { Metadata } from "next";
import { connection } from "next/server";
import { RecoveryForm } from "./recovery-form";

export const metadata: Metadata = { title: "Recuperar a senha | Mise" };

export default async function RecoveryPage() {
  // A static page could stay in a cache.
  await connection();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-4 py-8">
      <h1 className="text-2xl font-semibold">Recuperar a senha</h1>
      <RecoveryForm />
    </main>
  );
}
