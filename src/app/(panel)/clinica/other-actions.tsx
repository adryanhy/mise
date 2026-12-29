"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FormError } from "@/components/form-error";
import { Icon, type IconName } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { buttonClass } from "@/components/styles";
import { useToast } from "@/components/toast";
import type { FieldErrors } from "@/lib/validation/panel";
import type { Usage } from "@/server/clinic/catalog";
import { groupClass, headingClass, rowClass } from "./list";
import { futureText, Notice } from "./notice";

type Action = "deactivate" | "reactivate" | "delete";
type Result = { ok: true } | { ok: false; error: string; fields?: FieldErrors };

const DONE = {
  deactivate: {
    // The form shows "Desativado." too.
    text: "O agente parou de oferecer.",
    icon: "check",
  },
  reactivate: { text: "Reativado. O agente volta a oferecer.", icon: "check" },
  delete: { text: "Apagado.", icon: "check" },
} as const;
const FAILED = {
  deactivate: "Não deu para desativar. Tente de novo.",
  reactivate: "Não deu para reativar. Tente de novo.",
  delete: "Não deu para apagar. Tente de novo.",
};

/** The second tap of a double tap comes before this. */
const DOUBLE_TAP_MS = 600;

const UNUSED: Usage = { futureAppointments: 0, hasAppointments: false };

/** The end of a form that edits something that the agent offers. */
export function OtherActions({
  noun,
  name,
  usage = UNUSED,
  activation,
  deleteText,
  deletedToo,
  listHref,
  remove,
  onGone,
  onInvalid,
}: {
  /** Such as "procedimento". */
  noun: string;
  /** The saved one, not what is in the form. */
  name: string;
  /** Without it, no appointment ever points to the item. */
  usage?: Usage;
  /** Without it, the item can only be deleted. */
  activation?: {
    isActive: boolean;
    set: (active: boolean) => Promise<Result>;
    /** What the agent stops doing: in the row, and before it happens. */
    rowText: string;
    text: string;
  };
  deleteText: string;
  /** What else the delete takes away. */
  deletedToo?: string | null;
  listHref: string;
  remove: () => Promise<Result>;
  /** Another screen deleted it. */
  onGone: () => void;
  /** The saved item cannot be active as it is. */
  onInvalid?: (fields: FieldErrors) => void;
}) {
  const router = useRouter();
  const showToast = useToast();
  const [question, setQuestion] = useState<"deactivate" | "delete">(
    activation ? "deactivate" : "delete",
  );
  const [isOpen, setIsOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  // The state only changes in the next render: two quick taps would run twice.
  const isRunning = useRef(false);
  const reactivatedAt = useRef(0);
  const [failure, setFailure] = useState<Action | "used" | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const future = futureText(usage.futureAppointments);
  const isUsed = failure === "used";
  const isActive = activation?.isActive;
  const usedText = isActive
    ? "Tem agendamentos. Desative para parar de oferecer."
    : "Tem agendamentos. Não dá para apagar.";

  // The button that was pressed loses the focus while it is disabled.
  useEffect(() => {
    if (failure) cancelButton.current?.focus();
  }, [failure]);

  function ask(about: typeof question) {
    if (isBusy) return;
    // "Reativar" becomes "Desativar" under the finger.
    if (Date.now() - reactivatedAt.current < DOUBLE_TAP_MS) return;
    setFailure(null);
    setQuestion(about);
    setIsOpen(true);
  }

  async function run(action: Action) {
    if (isRunning.current) return;
    isRunning.current = true;
    setIsBusy(true);
    setFailure(null);
    if (action !== "reactivate") setQuestion(action);
    const result = await (
      action === "delete" ? remove() : activation!.set(action === "reactivate")
    ).catch(() => null);
    isRunning.current = false;
    setIsBusy(false);
    if (result?.ok) {
      if (action === "reactivate") reactivatedAt.current = Date.now();
      setIsOpen(false);
      showToast(DONE[action]);
      if (action === "delete") router.replace(listHref);
    } else if (result?.error === "NOT_FOUND") {
      setIsOpen(false);
      onGone();
    } else if (result?.error === "INVALID" && onInvalid) {
      setIsOpen(false);
      onInvalid(result.fields ?? {});
    } else {
      setFailure(result?.error === "HAS_APPOINTMENTS" ? "used" : action);
      // Esc can close the sheet before the answer: a failure opens it again.
      setIsOpen(action !== "reactivate");
    }
  }

  return (
    <section aria-labelledby="other-actions">
      <h2 id="other-actions" className={headingClass}>
        Outras ações
      </h2>
      <div className={groupClass}>
        {/* One button for both, so that the focus stays on it. */}
        {activation && (
          <ActionRow
            icon={isActive ? "pause" : "retry"}
            title={`${isActive ? "Desativar" : "Reativar"} ${noun}`}
            detail={
              isActive
                ? `${activation.rowText} Dá para reativar.`
                : "O agente volta a oferecer."
            }
            hasDialog={isActive ?? false}
            onPress={() => (isActive ? ask("deactivate") : run("reactivate"))}
          />
        )}
        <ActionRow
          icon={usage.hasAppointments ? "lock" : "trash"}
          title={`Apagar ${noun}`}
          detail={
            usage.hasAppointments
              ? usedText
              : "Some de vez. Não dá para desfazer."
          }
          isDanger
          isLocked={usage.hasAppointments}
          hasDialog
          onPress={() => ask("delete")}
        />
      </div>
      <FormError>{failure === "reactivate" && FAILED.reactivate}</FormError>

      <Sheet
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={`${question === "delete" ? "Apagar" : "Desativar"} ${name}?`}
        initialFocus={cancelButton}
      >
        {!isUsed && (
          <>
            <p className="mt-2.5 text-[0.9375rem] text-muted">
              {question === "delete"
                ? `${deleteText} Não dá para desfazer.`
                : `${activation?.text} Dá para reativar depois.`}
            </p>
            {question === "delete"
              ? deletedToo && (
                  <Notice icon="document" className="mt-3.5">
                    {deletedToo}
                  </Notice>
                )
              : future && (
                  <Notice icon="calendar" className="mt-3.5">
                    {future}
                  </Notice>
                )}
          </>
        )}
        <FormError>
          {isUsed
            ? usedText
            : failure && failure !== "reactivate" && FAILED[failure]}
        </FormError>
        <div className="mt-4 grid gap-3">
          {question === "delete" && !isUsed ? (
            <button
              type="button"
              onClick={() => run("delete")}
              disabled={isBusy}
              className={buttonClass.danger}
            >
              {isBusy ? "Apagando…" : "Apagar"}
            </button>
          ) : (
            isActive && (
              <button
                type="button"
                onClick={() => run("deactivate")}
                disabled={isBusy}
                className={buttonClass.primary}
              >
                {isBusy ? "Desativando…" : "Desativar"}
              </button>
            )
          )}
          <button
            ref={cancelButton}
            type="button"
            onClick={() => setIsOpen(false)}
            disabled={isBusy}
            className={buttonClass.soft}
          >
            Cancelar
          </button>
        </div>
      </Sheet>
    </section>
  );
}

function ActionRow({
  icon,
  title,
  detail,
  isDanger = false,
  isLocked = false,
  hasDialog,
  onPress,
}: {
  icon: IconName;
  title: string;
  detail: string;
  isDanger?: boolean;
  /** It stays in the order of the focus, so that everyone gets the reason. */
  isLocked?: boolean;
  hasDialog: boolean;
  onPress: () => void;
}) {
  const color = isLocked ? "text-muted" : isDanger ? "text-miss-ink" : "";
  return (
    <button
      type="button"
      aria-disabled={isLocked || undefined}
      aria-haspopup={hasDialog && !isLocked ? "dialog" : undefined}
      onClick={isLocked ? undefined : onPress}
      className={`${rowClass} ${isLocked ? "cursor-default" : ""}`}
    >
      <Icon name={icon} className={`size-5 ${color}`} />
      <span className="min-w-0">
        <span className={`block font-bold ${color}`}>{title}</span>
        <span className="block text-cap text-muted">{detail}</span>
      </span>
    </button>
  );
}
