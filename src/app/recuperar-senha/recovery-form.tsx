"use client";

import Link from "next/link";
import { useState, type SubmitEvent } from "react";
import { FormError } from "@/components/form-error";
import {
  buttonClass,
  inputClass,
  labelClass,
  linkClass,
} from "@/components/styles";
import { useIsReady } from "../use-is-ready";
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
      <div role="status" className="space-y-4">
        <p>
          Se houver uma conta com este e-mail, enviaremos um link para criar uma
          nova senha.
        </p>
        <p className="text-sm text-muted">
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
      className="space-y-4"
    >
      <div>
        <label htmlFor="email" className={labelClass}>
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
        <FormError>
          {progress === "failed" &&
            "Não foi possível pedir o link agora. Tente de novo em alguns minutos."}
        </FormError>
      </div>
      <button
        type="submit"
        disabled={!isReady || progress === "sending"}
        className={`${buttonClass.primary} mt-2 w-full`}
      >
        {progress === "sending" ? "Enviando..." : "Enviar link"}
      </button>
      <Link href="/login" className={linkClass}>
        Voltar para o login
      </Link>
    </form>
  );
}
