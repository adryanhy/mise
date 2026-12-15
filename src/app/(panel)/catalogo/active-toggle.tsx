"use client";

import { useActionState, useEffect, useRef, type SubmitEvent } from "react";
import { setActive } from "./actions";
import { secondaryClass } from "./styles";

export function ActiveToggle({
  id,
  name,
  active,
  updatedAt,
}: {
  id: string;
  name: string;
  active: boolean;
  updatedAt: string;
}) {
  const [state, formAction, isPending] = useActionState(setActive, null);
  // A double click can arrive before the first answer. The second request would
  // report a conflict with the first one.
  const isSending = useRef(false);

  useEffect(() => {
    isSending.current = false;
  }, [state]);

  function submitOnce(event: SubmitEvent<HTMLFormElement>) {
    if (isSending.current) event.preventDefault();
    isSending.current = true;
  }

  const label = active ? "Desativar" : "Reativar";
  return (
    <form action={formAction} onSubmit={submitOnce}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="updatedAt" value={updatedAt} />
      <input type="hidden" name="active" value={String(!active)} />
      {/* Not `disabled`, which would take the focus away from the keyboard. */}
      <button
        type="submit"
        aria-disabled={isPending}
        aria-label={`${label} ${name}`}
        className={secondaryClass}
      >
        {label}
      </button>
      <p role="status" className="text-sm font-medium text-green-800">
        {!isPending && state?.status === "saved"
          ? state.active
            ? "Produto reativado."
            : "Produto desativado."
          : null}
      </p>
      <p role="alert" className="text-sm font-medium text-red-700">
        {!isPending && state?.status === "refused"
          ? "Nada mudou: havia uma versão mais nova deste produto. Confira e tente de novo."
          : null}
      </p>
    </form>
  );
}
