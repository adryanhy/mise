"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { useToast } from "@/components/toast";
import { toFieldErrors, type FieldErrors } from "@/lib/validation/panel";
import { NOT_SAVED, SAVED } from "./edit-form";
import { savedHref } from "./saved-row";

type Result =
  | { ok: true; id?: string }
  | { ok: false; error: "INVALID"; fields: FieldErrors }
  | { ok: false; error: "NOT_FOUND" }
  | { ok: false; error: "LIMIT"; max: number };

/** Saves one item of the list `listHref`, and says what went wrong. */
export function useEditForm(listHref: string) {
  const router = useRouter();
  const showToast = useToast();
  const [problem, setProblem] = useState<FieldErrors | "save" | "gone" | null>(
    null,
  );
  const [isSaving, setIsSaving] = useState(false);
  // The state only changes in the next render: two quick taps would save twice.
  const isBusy = useRef(false);
  const ref = useRef<HTMLFormElement>(null);
  const errors = problem && typeof problem === "object" ? problem : {};

  useEffect(() => {
    if (!problem || typeof problem !== "object") return;
    ref.current
      ?.querySelector<HTMLElement>("[aria-invalid=true], [data-invalid]")
      ?.focus();
  }, [problem]);

  /** `schema` is the same that the server uses. `id` is of an existing item. */
  async function save<Input>(
    schema: z.ZodType<unknown, Input>,
    input: Input,
    send: (input: Input) => Promise<Result>,
    id?: string,
  ) {
    if (isBusy.current) return;
    const parsed = schema.safeParse(input);
    if (!parsed.success) return setProblem(toFieldErrors(parsed.error));
    isBusy.current = true;
    setProblem(null);
    setIsSaving(true);
    const result = await send(input).catch(() => null);
    if (result?.ok) {
      showToast(SAVED);
      // The way back does not go through this screen again.
      router.replace(savedHref(listHref, id ?? result.id ?? ""));
      return;
    }
    isBusy.current = false;
    setIsSaving(false);
    if (!result) setProblem("save");
    else if (result.error === "NOT_FOUND") setProblem("gone");
    else if (result.error === "LIMIT") {
      setProblem({ form: `Limite de ${result.max} itens atingido.` });
    } else setProblem(result.fields);
  }

  return {
    errors,
    save,
    /** For when another action of the screen finds out. */
    onGone: () => setProblem("gone"),
    onInvalid: (fields: FieldErrors) => setProblem(fields),
    /** For `EditForm`. */
    form: {
      ref,
      backHref: listHref,
      isSaving,
      error:
        problem === "save" ? (
          NOT_SAVED
        ) : problem === "gone" ? (
          <>
            Este item não existe mais. Ele pode ter sido apagado em outro
            aparelho.{" "}
            <Link href={listHref} className="underline">
              Voltar à lista
            </Link>
          </>
        ) : (
          problem &&
          (errors.form ?? "Nada foi salvo. Corrija os campos indicados.")
        ),
    },
  };
}
