"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { buttonClass, inputClass, linkClass, useIsReady } from "../form-parts";
import { requestLogin } from "./request-login";

export function LoginForm({ next }: { next: string }) {
  const [error, setError] = useState<string | null>(null);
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
    if (password instanceof HTMLInputElement) password.value = "";
    setError(result.error);
    setIsPending(false);
  }

  return (
    // With "post", the password never goes to the address bar.
    <form
      method="post"
      action="/api/auth/login"
      onSubmit={handleSubmit}
      className="mt-8 space-y-5"
    >
      <div>
        <label htmlFor="email" className="text-sm font-medium">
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
        <label htmlFor="password" className="text-sm font-medium">
          Senha
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={200}
          className={inputClass}
        />
      </div>
      <p role="alert" className="text-sm font-medium text-red-700 empty:hidden">
        {error}
      </p>
      <button
        type="submit"
        disabled={!isReady || isPending}
        className={buttonClass}
      >
        {isPending ? "Entrando..." : "Entrar"}
      </button>
      <Link href="/recuperar-senha" className={linkClass}>
        Esqueci a senha
      </Link>
    </form>
  );
}
