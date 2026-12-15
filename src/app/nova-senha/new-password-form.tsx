"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { newPasswordSchema } from "@/lib/validation/password";
import { buttonClass, inputClass } from "../form-parts";
import { useLinkCode } from "./link-code";
import { requestNewPassword } from "./request-new-password";

/** `code` is the one that failed, so that another link opens the form again. */
type Failure = { code: string; message: string; needsNewLink: boolean };

export function NewPasswordForm() {
  const code = useLinkCode();
  const [lastFailure, setFailure] = useState<Failure | null>(null);
  const [isPending, setIsPending] = useState(false);
  const failure = lastFailure?.code === code ? lastFailure : null;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!code) return;
    const form = event.currentTarget;
    const password = String(new FormData(form).get("password"));

    // The server repeats this check. Here it only saves a request.
    const check = newPasswordSchema.safeParse(password);
    if (!check.success) {
      const message = check.error.issues[0]?.message ?? "";
      setFailure({ code, message, needsNewLink: false });
      return;
    }

    setFailure(null);
    setIsPending(true);
    const result = await requestNewPassword(code, password);
    if (result.ok) {
      // A full load, so that no page from another account is reused.
      window.location.replace("/login?senha=alterada");
      return;
    }
    form.reset();
    setFailure({ code, ...result });
    setIsPending(false);
  }

  if (code === null || failure?.needsNewLink) {
    return (
      <div className="mt-6 space-y-6">
        <p role="alert">
          {failure?.message ??
            "Abra de novo o link que enviamos por e-mail. Se ele não valer mais, peça outro."}
        </p>
        <Link href="/recuperar-senha" className={buttonClass}>
          Pedir novo link
        </Link>
      </div>
    );
  }

  return (
    // With "post", the password never goes to the address bar.
    <form
      method="post"
      action="/api/auth/nova-senha"
      onSubmit={handleSubmit}
      className="mt-8 space-y-5"
    >
      <div>
        <label htmlFor="password" className="text-sm font-medium">
          Nova senha
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          aria-describedby="password-hint"
          className={inputClass}
        />
        <p id="password-hint" className="mt-1 text-sm text-neutral-700">
          Pelo menos 12 caracteres.
        </p>
      </div>
      <p role="alert" className="text-sm font-medium text-red-700 empty:hidden">
        {failure?.message}
      </p>
      <button
        type="submit"
        disabled={!code || isPending}
        className={buttonClass}
      >
        {isPending ? "Salvando..." : "Salvar nova senha"}
      </button>
    </form>
  );
}
