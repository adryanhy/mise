import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { internalPath } from "@/lib/internal-path";
import { getSessionUser } from "@/server/auth";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar | Mise" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next: wanted, senha } = await searchParams;
  const next = internalPath(wanted);
  if (await getSessionUser()) redirect(next);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-4 py-8">
      <h1 className="text-2xl font-semibold">Entrar no Mise</h1>
      {senha === "alterada" && (
        <p role="status" className="mt-4 text-sm font-medium text-green-800">
          Senha alterada. Entre com a nova senha. Se não conseguir entrar, peça
          outro link.
        </p>
      )}
      <LoginForm next={next} />
    </main>
  );
}
