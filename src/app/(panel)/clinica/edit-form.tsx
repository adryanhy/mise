"use client";

import type { ReactNode, Ref } from "react";
import { FormError } from "@/components/form-error";
import { buttonClass } from "@/components/styles";
import { BackTitle } from "./back-title";

export const SAVED = {
  text: "Salvo. O agente já usa a nova informação.",
  icon: "check",
} as const;
export const NOT_SAVED =
  "Não deu para salvar. O que você digitou continua aqui.";

/** A screen that edits something, with "Salvar" fixed at the bottom. */
export function EditForm({
  ref,
  title,
  backHref,
  isSaving,
  error,
  onSave,
  children,
}: {
  ref?: Ref<HTMLFormElement>;
  title: string;
  backHref: string;
  isSaving: boolean;
  /** Shown below the button. */
  error: ReactNode;
  onSave: () => void;
  children: ReactNode;
}) {
  return (
    <form
      ref={ref}
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
      noValidate
      // On the phone it fills the screen: 8.5rem is the space of the layout.
      className="flex flex-col max-md:min-h-[calc(100dvh-8.5rem)]"
    >
      <BackTitle href={backHref} title={title} />
      {/* The fixed button never covers what has the focus. */}
      <div className="mt-4 mb-6 **:scroll-mb-36">{children}</div>
      {/* Over the space that the layout leaves for the bar of tabs. */}
      <div className="sticky bottom-0 -mx-4 mt-auto -mb-28 border-t border-line bg-bg px-5 pt-2.5 pb-5.5 md:mb-0">
        <button
          type="submit"
          disabled={isSaving}
          className={`w-full ${buttonClass.primary}`}
        >
          {isSaving ? "Salvando…" : "Salvar"}
        </button>
        <FormError>{error}</FormError>
      </div>
    </form>
  );
}
