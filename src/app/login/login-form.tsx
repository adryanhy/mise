"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { FormError } from "@/components/form-error";
import { PasswordInput } from "@/components/password-input";
import {
  buttonClass,
  inputClass,
  labelClass,
  linkClass,
} from "@/components/styles";
import { useIsReady } from "../use-is-ready";
import { requestLogin, type LoginFailure } from "./request-login";

export function LoginForm({ next }: { next: string }) {
  const [error, setError] = useState<LoginFailure | null>(null);
  const [isPending, setIsPending] = useState(false);
  const isReady = useIsReady();

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError(null);
    setIsPending(true);

    const result = await requestLogin({
      email: data.get("email"),
      password: data.get("password"),
      next,
    });
    if ("redirectTo" in result) {
      // A full load, so that no page from before the login is reused.
      window.location.assign(result.redirectTo);
      return;
    }
    const password = form.elements.namedItem("password");
    if (password instanceof HTMLInputElement) {
      password.value = "";
      // The disabled button lost the focus.
      password.focus();
    }
    setError(result);
    setIsPending(false);
  }

  return (
    // With "post", the password never goes to the address bar.
    <form
      method="post"
      action="/api/auth/login"
      onSubmit={handleSubmit}
      className="space-y-4"
    >
      <div>
        <label htmlFor="email" className={labelClass}>
          E-mail
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          maxLength={254}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="password" className={labelClass}>
          Senha
        </label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          required
          maxLength={200}
          aria-invalid={error?.isRefused || undefined}
          aria-describedby="login-error"
        />
        <FormError id="login-error">{error?.error}</FormError>
      </div>
      <button
        type="submit"
        disabled={!isReady || isPending}
        className={`${buttonClass.primary} mt-2 w-full`}
      >
        {isPending ? "Entrando..." : "Entrar"}
      </button>
      <Link href="/recuperar-senha" className={linkClass}>
        Esqueci a senha
      </Link>
    </form>
  );
}
