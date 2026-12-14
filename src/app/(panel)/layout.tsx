import { getCurrentStore } from "@/server/auth";
import { signOut } from "./actions";

export default async function PanelLayout({ children }: LayoutProps<"/">) {
  const store = await getCurrentStore();

  return (
    <>
      <header className="border-b border-neutral-300">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3">
          <span className="min-w-0 font-semibold wrap-break-word">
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
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8">
        {store ? children : <p>Seu acesso ainda não está liberado</p>}
      </main>
    </>
  );
}
