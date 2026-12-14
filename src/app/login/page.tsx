import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { internalPath } from "@/lib/internal-path";
import { getSessionUser } from "@/server/auth";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar | Mise" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const next = internalPath((await searchParams).next);
  if (await getSessionUser()) redirect(next);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-4 py-8">
      <h1 className="text-2xl font-semibold">Entrar no Mise</h1>
      <LoginForm next={next} />
    </main>
  );
}
