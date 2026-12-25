"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Brand } from "@/components/brand";
import { Icon } from "@/components/icon";
import { EmptyState } from "@/components/screen-state";
import { buttonClass } from "@/components/styles";
import { useIsReady } from "@/app/use-is-ready";
import { RestartDemo } from "../clinica/restart-demo";
import { Refresh } from "../refresh";
import { endPresentation } from "./actions";
import {
  ClientSimulation,
  forgetConversation,
  type SimulationTexts,
} from "./client-simulation";

/**
 * The panel next to the simulated client, on a notebook. It stays while the
 * screens change, so the conversation goes on.
 */
export function Presentation({
  storeName,
  texts,
  tabs,
  children,
}: {
  storeName: string;
  texts: SimulationTexts;
  tabs: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const isReady = useIsReady();
  // Another number is another conversation.
  const [talk, setTalk] = useState(0);

  function restart() {
    forgetConversation();
    setTalk(talk + 1);
    router.push("/");
  }

  return (
    <>
      <main className="min-[1280px]:hidden">
        <EmptyState
          icon="info"
          title="O Modo apresentação precisa de uma tela maior."
          text="Use um notebook ou amplie a janela."
          action={
            <form action={endPresentation} className="grid">
              <button type="submit" className={buttonClass.primary}>
                Voltar ao painel
              </button>
            </form>
          }
        />
      </main>

      <div className="flex h-dvh flex-col max-[1279px]:hidden">
        <header className="flex min-h-16 flex-none flex-wrap items-center gap-3.5 border-b border-line px-4.5 py-1.5">
          <Brand />
          {tabs}
          <p className="rounded-2xl bg-surface-2 px-3 py-1.5 text-badge font-bold text-muted">
            Modo apresentação · dados de exemplo
          </p>
          <div className="ml-auto">
            <RestartDemo
              onDone={restart}
              className={`gap-2 ${buttonClass.small}`}
            >
              <Icon name="retry" />
              Recomeçar demo
            </RestartDemo>
          </div>
        </header>
        {/* What scrolls is "relative", to also hold the texts of the screen
            reader. Without it, they would make the page scroll. */}
        <div className="flex min-h-0 flex-1">
          <aside
            aria-label={texts.caption}
            className="relative flex w-95 max-w-[380px] flex-none flex-col overflow-y-auto border-r border-line bg-surface-2"
          >
            <p className="px-4 pt-2.5 pb-2 text-badge font-bold text-muted">
              {texts.caption}
            </p>
            {isReady && (
              <ClientSimulation
                key={talk}
                storeName={storeName}
                texts={texts}
              />
            )}
          </aside>
          <main className="relative min-w-0 flex-1 overflow-y-auto">
            {/* The conversations have their own columns, up to the edges. */}
            <div
              className={
                pathname === "/conversas" ? "h-full" : "max-w-185 px-6.5 py-5"
              }
            >
              {children}
            </div>
          </main>
        </div>
      </div>
      <Refresh everySeconds={3} />
    </>
  );
}
