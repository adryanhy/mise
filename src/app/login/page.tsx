import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { internalPath } from "@/lib/internal-path";
import { DEFAULT_SEGMENT, getTerms } from "@/lib/terms";
import { getSessionUser } from "@/server/auth";
import { AuthScreen } from "../auth-screen";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar | Mise" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next: wanted, senha } = await searchParams;
  const next = internalPath(wanted);
  if (await getSessionUser()) redirect(next);
  const { t } = getTerms(DEFAULT_SEGMENT);

  return (
    <AuthScreen
      title="Entrar no Mise"
      text={`Use o e-mail e a senha ${t("negocio_do_seu")}.`}
      footer={`Ainda não tem acesso? Peça um convite a quem administra ${t("negocio_artigo")}.`}
    >
      {senha === "alterada" && (
        <p
          role="status"
          className="mb-6 rounded-item bg-ok-bg p-4 text-sm font-semibold text-ok-ink"
        >
          Senha alterada. Entre com a nova senha. Se não conseguir entrar, peça
          outro link.
        </p>
      )}
      <LoginForm next={next} />
    </AuthScreen>
  );
}
