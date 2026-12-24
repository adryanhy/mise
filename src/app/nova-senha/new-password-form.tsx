"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { FormError } from "@/components/form-error";
import { PasswordInput } from "@/components/password-input";
import { buttonClass, labelClass } from "@/components/styles";
import { newPasswordSchema } from "@/lib/validation/password";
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
      <div className="space-y-6">
        <p role="alert">
          {failure?.message ??
            "Abra de novo o link que enviamos por e-mail. Se ele não valer mais, peça outro."}
        </p>
        <Link
          href="/recuperar-senha"
          className={`${buttonClass.primary} mt-2 w-full`}
        >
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
      className="space-y-4"
    >
      <div>
        <label htmlFor="password" className={labelClass}>
          Nova senha
        </label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          required
          aria-invalid={failure ? true : undefined}
          aria-describedby="password-hint password-error"
        />
        <p id="password-hint" className="mt-1.5 text-sm text-muted">
          Pelo menos 12 caracteres.
        </p>
        <FormError id="password-error">{failure?.message}</FormError>
      </div>
      <button
        type="submit"
        disabled={!code || isPending}
        className={`${buttonClass.primary} mt-2 w-full`}
      >
        {isPending ? "Salvando..." : "Salvar nova senha"}
      </button>
    </form>
  );
}
