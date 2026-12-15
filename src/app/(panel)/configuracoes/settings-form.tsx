"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type SubmitEvent,
} from "react";
import type { PixKeyType } from "@/lib/pix-key";
import {
  readStoreSettingsForm,
  storeSettingsSchema,
  toStoreSettingsErrors,
  toStoreSettingsInput,
  type StoreSettingsErrors,
  type StoreSettingsForm,
} from "@/lib/validation/store-settings";
import { Field, inputProps } from "../field";
import { saveSettings } from "./actions";

const PIX_KEY_LABELS: Record<PixKeyType, string> = {
  cpf: "CPF",
  cnpj: "CNPJ",
  email: "E-mail",
  phone: "Celular",
  random: "Chave aleatória",
};

export function SettingsForm({ current }: { current: StoreSettingsForm }) {
  const [state, formAction, isPending] = useActionState(saveSettings, null);
  // Problems found before sending. They replace the answer of the server.
  const [localErrors, setLocalErrors] = useState<StoreSettingsErrors | null>(
    null,
  );
  const form = useRef<HTMLFormElement>(null);
  // A double click can arrive before React disables the button. The second
  // request would report a conflict with the first one.
  const isSending = useRef(false);

  const refused = state && state.status !== "saved" ? state : null;
  const values = refused?.values ?? current;
  const errors =
    localErrors ?? (state?.status === "invalid" ? state.errors : {});
  const hasErrors = Object.keys(errors).length > 0;

  useEffect(() => {
    isSending.current = false;
  }, [state]);

  useEffect(() => {
    if (!hasErrors) return;
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [hasErrors, localErrors, state]);

  function validate(event: SubmitEvent<HTMLFormElement>) {
    if (isSending.current) return event.preventDefault();
    const typed = readStoreSettingsForm(new FormData(event.currentTarget));
    const result = storeSettingsSchema.safeParse(toStoreSettingsInput(typed));
    if (result.success) isSending.current = true;
    else event.preventDefault();
    setLocalErrors(
      result.success ? null : toStoreSettingsErrors(result.error.issues),
    );
  }

  const field = (name: keyof StoreSettingsForm, hint?: "hint") => ({
    ...inputProps(name, { hint: hint !== undefined, error: errors[name] }),
    name,
    defaultValue: values[name],
  });

  return (
    <form
      ref={form}
      action={formAction}
      onSubmit={validate}
      noValidate
      className="mt-6 space-y-5"
    >
      <input type="hidden" name="updatedAt" value={values.updatedAt} />
      <Field id="name" label="Nome da loja" error={errors.name}>
        <input {...field("name")} autoComplete="off" required />
      </Field>
      <Field
        id="pixKeyType"
        label="Tipo da chave Pix"
        error={errors.pixKeyType}
      >
        {/* The key makes React apply a new default value to a select. */}
        <select key={values.pixKeyType} {...field("pixKeyType")} required>
          <option value="">Escolha</option>
          {Object.entries(PIX_KEY_LABELS).map(([type, label]) => (
            <option key={type} value={type}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field
        id="pixKey"
        label="Chave Pix"
        hint="Confira com atenção: os clientes vão pagar o sinal para esta chave."
        error={errors.pixKey}
      >
        <input
          {...field("pixKey", "hint")}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
      </Field>
      <Field
        id="deposit"
        label="Sinal (%)"
        hint="Parte do total que o cliente paga para reservar a data."
        error={errors.deposit}
      >
        <input
          {...field("deposit", "hint")}
          inputMode="decimal"
          autoComplete="off"
          required
        />
      </Field>
      <Field
        id="deliveryFee"
        label="Taxa de entrega (R$)"
        hint="Em branco, a loja oferece só retirada. Com 0, a entrega é grátis."
        error={errors.deliveryFee}
      >
        <input
          {...field("deliveryFee", "hint")}
          inputMode="decimal"
          autoComplete="off"
        />
      </Field>
      <Field
        id="cancellationPolicy"
        label="Política de cancelamento"
        hint="O cliente lê este texto antes de aceitar a encomenda."
        error={errors.cancellationPolicy}
      >
        <textarea {...field("cancellationPolicy", "hint")} rows={5} required />
      </Field>

      <div role="alert" className="text-sm font-medium text-red-700">
        {isPending ? null : hasErrors ? (
          <p>
            {errors.updatedAt ?? "Nada foi salvo. Corrija os campos indicados."}
          </p>
        ) : state?.status === "conflict" ? (
          <p>
            Nada foi salvo. Há uma versão mais nova destas configurações.{" "}
            {/* A full load, so that the form starts again. */}
            <a href="/configuracoes" className="underline">
              Carregar a versão nova
            </a>
          </p>
        ) : null}
      </div>
      <p role="status" className="text-sm font-medium text-green-800">
        {!isPending && !hasErrors && state?.status === "saved"
          ? "Configurações salvas."
          : null}
      </p>
      <button
        type="submit"
        disabled={isPending}
        className="w-full rounded-lg bg-neutral-900 px-4 py-3 text-base font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-60"
      >
        {isPending ? "Salvando..." : "Salvar"}
      </button>
    </form>
  );
}
