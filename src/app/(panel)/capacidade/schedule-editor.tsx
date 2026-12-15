"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type SubmitEvent,
} from "react";
import {
  scheduleSettingsSchema,
  type CapacityMode,
} from "@/lib/validation/schedule";
import {
  formatBusinessDate,
  formDayStatus,
  MODE_UNITS,
  toFormErrors,
  toScheduleInput,
  WEEKDAY_NAMES,
  WEEKDAY_ORDER,
  type FormErrors,
  type ScheduleForm,
  type WeekdayForm,
} from "@/lib/validation/schedule-form";
import { primaryClass, secondaryClass } from "../catalogo/styles";
import { Field, inputProps } from "../field";
import { saveSchedule, type SaveScheduleState } from "./actions";

const MODES: { mode: CapacityMode; label: string; hint: string }[] = [
  {
    mode: "orders",
    label: "Por encomendas",
    hint: "Cada encomenda ocupa 1 vaga, seja qual for o tamanho.",
  },
  {
    mode: "units",
    label: "Por unidades",
    hint: "Cada item ocupa a quantidade vezes o peso na agenda do produto.",
  },
];

const STATUS_TEXT = {
  NO_SERVICE: "Fechado: sem atendimento. Nenhuma exceção abre este dia.",
  CLOSED: "Fechado: limite 0. Uma exceção pode abrir uma data.",
} as const;

export function ScheduleEditor({ current }: { current: ScheduleForm }) {
  const [state, formAction, isPending] = useActionState(saveSchedule, null);
  const [mode, setMode] = useState(current.capacityMode);
  const [days, setDays] = useState(current.weekdays);
  // Problems found before sending. They replace the answer of the server.
  const [localErrors, setLocalErrors] = useState<FormErrors | null>(null);
  // The confirmation that the user closed without changing the mode.
  const [dismissed, setDismissed] = useState<SaveScheduleState>(null);
  const form = useRef<HTMLFormElement>(null);
  // A double click can arrive before React disables the button.
  const isSending = useRef(false);

  const errors =
    localErrors ?? (state?.status === "invalid" ? state.errors : {});
  const hasErrors = Object.keys(errors).length > 0;
  const confirm =
    state?.status === "confirm" &&
    state !== dismissed &&
    mode !== current.capacityMode
      ? state
      : null;

  useEffect(() => {
    isSending.current = false;
  }, [state]);

  useEffect(() => {
    if (!hasErrors) return;
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [hasErrors, localErrors, state]);

  useEffect(() => {
    if (confirm) document.getElementById("confirm-mode")?.focus();
  }, [confirm]);

  /**
   * Sends without the form action of React, which resets the form after each
   * answer: the radios would go back to the saved mode while the screen still
   * shows the new one, and the confirmation would send the old mode.
   */
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSending.current) return;
    const input = toScheduleInput({
      capacityMode: mode,
      scheduleUpdatedAt: current.scheduleUpdatedAt,
      weekdays: days,
    });
    const result = scheduleSettingsSchema.safeParse(input);
    setLocalErrors(result.success ? null : toFormErrors(result.error.issues));
    if (!result.success) return;

    isSending.current = true;
    const data = new FormData(event.currentTarget, event.nativeEvent.submitter);
    data.set("capacityMode", mode);
    startTransition(() => formAction(data));
  }

  function change(weekday: number, field: keyof WeekdayForm, value: string) {
    setDays((list) =>
      list.map((day, index) =>
        index === weekday ? { ...day, [field]: value } : day,
      ),
    );
  }

  function keepMode() {
    setMode(current.capacityMode);
    setDismissed(state);
  }

  const [one, many] = MODE_UNITS[mode === "units" ? "units" : "orders"];

  return (
    <form ref={form} onSubmit={submit} noValidate className="mt-6 space-y-6">
      <input
        type="hidden"
        name="scheduleUpdatedAt"
        value={current.scheduleUpdatedAt}
      />
      <fieldset aria-describedby={errors.capacityMode && "capacityMode-error"}>
        <legend className="text-lg font-semibold">Como contar as vagas</legend>
        <div className="mt-2 space-y-2">
          {MODES.map(({ mode: value, label, hint }) => (
            <label
              key={value}
              className="flex gap-3 rounded-lg border border-neutral-300 p-3 has-checked:border-neutral-900"
            >
              <input
                type="radio"
                name="capacityMode"
                value={value}
                checked={mode === value}
                onChange={() => setMode(value)}
                className="mt-1 size-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
              />
              <span>
                <span className="block font-medium">{label}</span>
                <span className="block text-sm text-neutral-700">{hint}</span>
              </span>
            </label>
          ))}
        </div>
        {errors.capacityMode && (
          <p
            id="capacityMode-error"
            className="mt-1 text-sm font-medium text-red-700"
          >
            {errors.capacityMode}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend className="text-lg font-semibold">Semana</legend>
        <p className="mt-1 text-sm text-neutral-700">
          Limite em branco ou sem horário: dia sem atendimento. Limite 0 com
          horário: fechado, mas uma exceção pode abrir uma data. Início e fim
          valem para retirada e entrega.
        </p>
        <div className="mt-3 space-y-4">
          {WEEKDAY_ORDER.map((weekday) => {
            const day = days[weekday]!;
            const status = formDayStatus(day);
            const id = (field: string) => `${field}-${weekday}`;
            const input = (field: keyof WeekdayForm) => ({
              ...inputProps(id(field), { error: errors[id(field)] }),
              name: id(field),
              value: day[field],
              onChange: (event: { target: { value: string } }) =>
                change(weekday, field, event.target.value),
            });
            return (
              <fieldset
                key={weekday}
                className="rounded-lg border border-neutral-300 p-3"
              >
                <legend className="px-1 font-medium">
                  {WEEKDAY_NAMES[weekday]}
                </legend>
                <p className="text-sm text-neutral-700">
                  {status === "OPEN"
                    ? `Aberto: até ${Number(day.capacity)} ${Number(day.capacity) === 1 ? one : many}.`
                    : STATUS_TEXT[status]}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="col-span-2 sm:col-span-1">
                    <Field
                      id={id("capacity")}
                      label="Limite"
                      error={errors[id("capacity")]}
                    >
                      <input
                        {...input("capacity")}
                        inputMode="numeric"
                        autoComplete="off"
                      />
                    </Field>
                  </div>
                  <Field
                    id={id("opensAt")}
                    label="Início"
                    error={errors[id("opensAt")]}
                  >
                    <input {...input("opensAt")} type="time" />
                  </Field>
                  <Field
                    id={id("closesAt")}
                    label="Fim"
                    error={errors[id("closesAt")]}
                  >
                    <input {...input("closesAt")} type="time" />
                  </Field>
                </div>
              </fieldset>
            );
          })}
        </div>
      </fieldset>

      {confirm && (
        <section
          id="confirm-mode"
          tabIndex={-1}
          aria-labelledby="confirm-mode-title"
          className="rounded-lg border border-amber-700 bg-amber-50 p-4 text-base"
        >
          <h2 id="confirm-mode-title" className="font-semibold">
            {confirm.again
              ? "A lista mudou. Confira de novo antes de trocar o modo."
              : "Estas datas ficam acima do limite com o novo modo"}
          </h2>
          <p className="mt-1">
            Nenhuma encomenda será cancelada. Esses dias só não aceitam novas.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {confirm.overLimit.map(({ date, used, capacity }) => (
              <li key={date}>
                {formatBusinessDate(date)}: {used} {used === 1 ? one : many}{" "}
                para limite {capacity}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <button
              type="submit"
              name="confirmedOverLimit"
              value={JSON.stringify(confirm.overLimit)}
              disabled={isPending}
              className={`${primaryClass} sm:w-auto`}
            >
              Confirmar e salvar
            </button>
            <button type="button" onClick={keepMode} className={secondaryClass}>
              Manter o modo atual
            </button>
          </div>
        </section>
      )}

      <div role="alert" className="text-sm font-medium text-red-700">
        {isPending ? null : hasErrors ? (
          <p>{errors.form ?? "Nada foi salvo. Corrija os campos indicados."}</p>
        ) : state?.status === "conflict" ? (
          <p>
            Nada foi salvo. Os horários mudaram em outra aba ou aparelho.{" "}
            {/* A full load, so that the form starts again. */}
            <a href="/capacidade" className="underline">
              Carregar a versão nova
            </a>
          </p>
        ) : null}
      </div>
      <p role="status" className="text-sm font-medium text-green-800">
        {!isPending && !hasErrors && state?.status === "saved"
          ? "Horários salvos."
          : null}
      </p>
      {!confirm && (
        <button type="submit" disabled={isPending} className={primaryClass}>
          {isPending ? "Salvando..." : "Salvar horários"}
        </button>
      )}
    </form>
  );
}
