"use client";

import { useEffect, useRef, useState } from "react";
import { FormError } from "@/components/form-error";
import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { buttonClass } from "@/components/styles";
import { useToast } from "@/components/toast";
import { resetDemo } from "../demo-actions";
import { rowClass } from "./list";

export function RestartDemo() {
  const showToast = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const [isRestarting, setIsRestarting] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);

  // The button that was pressed loses the focus while it is disabled.
  useEffect(() => {
    if (hasFailed) cancelButton.current?.focus();
  }, [hasFailed]);

  async function restart() {
    setIsRestarting(true);
    setHasFailed(false);
    const result = await resetDemo().catch(() => null);
    setIsRestarting(false);
    setHasFailed(!result?.ok);
    // Esc can close the sheet before the answer: a failure opens it again.
    setIsOpen(!result?.ok);
    if (result?.ok) {
      showToast({
        text: "Demo recomeçada. Os dados de exemplo voltaram.",
        icon: "check",
      });
    }
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          if (!isRestarting) setHasFailed(false);
          setIsOpen(true);
        }}
        className={rowClass}
      >
        <Icon name="retry" className="size-5 text-miss-ink" />
        <span className="min-w-0">
          <span className="block font-bold text-miss-ink">Recomeçar demo</span>
          <span className="block text-cap text-muted">
            Volta agenda e conversas ao exemplo
          </span>
        </span>
      </button>
      <Sheet
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="Recomeçar a demonstração?"
        initialFocus={cancelButton}
      >
        <div className="mt-2.5 text-[0.9375rem]">
          <p className="text-muted">
            Tudo volta ao exemplo inicial, pronto para a próxima reunião:
          </p>
          <ul className="mt-2 list-disc pl-5">
            <li>agenda de hoje e da semana</li>
            <li>conversas e status</li>
            <li>preços e horários editados</li>
          </ul>
          <p className="mt-2.5 text-muted">Não dá para desfazer.</p>
        </div>
        <FormError>
          {hasFailed && "Não deu para recomeçar. Tente de novo."}
        </FormError>
        <div className="mt-3 grid gap-3">
          <button
            type="button"
            onClick={restart}
            disabled={isRestarting}
            className={buttonClass.danger}
          >
            {isRestarting ? "Recomeçando…" : "Recomeçar demo"}
          </button>
          <button
            ref={cancelButton}
            type="button"
            onClick={() => setIsOpen(false)}
            disabled={isRestarting}
            className={buttonClass.soft}
          >
            Cancelar
          </button>
        </div>
      </Sheet>
    </>
  );
}
