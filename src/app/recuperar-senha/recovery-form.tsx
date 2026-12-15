"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { buttonClass, inputClass, linkClass, useIsReady } from "../form-parts";
import { requestRecovery } from "./request-recovery";

type Progress = "idle" | "sending" | "sent" | "failed";

export function RecoveryForm() {
  const [progress, setProgress] = useState<Progress>("idle");
  const isReady = useIsReady();

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email");
    setProgress("sending");
    setProgress((await requestRecovery(email)) ? "sent" : "failed");
  }

  if (progress === "sent") {
    return (
      <div role="status" className="mt-6 space-y-4">
        <p>
          Se houver uma conta com este e-mail, enviaremos um link para criar uma
          nova senha.
        </p>
        <p className="text-sm text-neutral-700">
          Não chegou? Olhe o spam e espere 5 minutos para pedir de novo.
        </p>
        <Link href="/login" className={linkClass}>
          Voltar para o login
        </Link>
      </div>
    );
  }

  return (
    <form
      method="post"
      action="/api/auth/recuperar-senha"
      onSubmit={handleSubmit}
      className="mt-8 space-y-5"
    >
      <div>
        <label htmlFor="email" className="text-sm font-medium">
          E-mail da conta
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
      <p role="alert" className="text-sm font-medium text-red-700 empty:hidden">
        {progress === "failed" &&
          "Não foi possível pedir o link agora. Tente de novo em alguns minutos."}
      </p>
      <button
        type="submit"
        disabled={!isReady || progress === "sending"}
        className={buttonClass}
      >
        {progress === "sending" ? "Enviando..." : "Enviar link"}
      </button>
      <Link href="/login" className={linkClass}>
        Voltar para o login
      </Link>
    </form>
  );
}
