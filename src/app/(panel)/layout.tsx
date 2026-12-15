import Link from "next/link";
import { getCurrentStore } from "@/server/auth";
import { signOut } from "./actions";

const linkClass =
  "rounded-lg py-2 text-base underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

export default async function PanelLayout({ children }: LayoutProps<"/">) {
  const store = await getCurrentStore();

  return (
    <>
      <header className="border-b border-neutral-300">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <span className="min-w-0 flex-1 font-semibold wrap-break-word">
            {store?.name ?? "Mise"}
          </span>
          <form action={signOut}>
            <button
              type="submit"
              className="rounded-lg border border-neutral-500 px-4 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
            >
              Sair
            </button>
          </form>
          {store && (
            // In its own row: the name of the store can be long.
            <nav aria-label="Painel" className="flex w-full flex-wrap gap-x-4">
              <Link href="/catalogo" className={linkClass}>
                Catálogo
              </Link>
              <Link href="/capacidade" className={linkClass}>
                Capacidade
              </Link>
              <Link href="/configuracoes" className={linkClass}>
                Configurações
              </Link>
            </nav>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8">
        {store ? children : <p>Seu acesso ainda não está liberado</p>}
      </main>
    </>
  );
}
