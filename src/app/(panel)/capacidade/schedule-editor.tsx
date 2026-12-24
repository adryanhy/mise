"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type SubmitEvent,
} from "react";
import { scheduleSettingsSchema } from "@/lib/validation/schedule";
import {
  isOpen,
  toFormErrors,
  toScheduleInput,
  WEEKDAY_NAMES,
  WEEKDAY_ORDER,
  type FormErrors,
  type ScheduleForm,
  type WeekdayForm,
} from "@/lib/validation/schedule-form";
import { Field, inputProps } from "../field";
import { saveSchedule } from "./actions";

export function ScheduleEditor({ current }: { current: ScheduleForm }) {
  const [state, formAction, isPending] = useActionState(saveSchedule, null);
  const [days, setDays] = useState(current.weekdays);
  // Problems found before sending. They replace the answer of the server.
  const [localErrors, setLocalErrors] = useState<FormErrors | null>(null);
  const form = useRef<HTMLFormElement>(null);
  // A double click can arrive before React disables the button.
  const isSending = useRef(false);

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

  /**
   * Sends without the form action of React, which resets the form after each
   * answer.
   */
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSending.current) return;
    const input = toScheduleInput({
      scheduleUpdatedAt: current.scheduleUpdatedAt,
      weekdays: days,
    });
    const result = scheduleSettingsSchema.safeParse(input);
    setLocalErrors(result.success ? null : toFormErrors(result.error.issues));
    if (!result.success) return;

    isSending.current = true;
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }

  function change(weekday: number, field: keyof WeekdayForm, value: string) {
    setDays((list) =>
      list.map((day, index) =>
        index === weekday ? { ...day, [field]: value } : day,
      ),
    );
  }

  return (
    <form ref={form} onSubmit={submit} noValidate className="mt-6 space-y-6">
      <input
        type="hidden"
        name="scheduleUpdatedAt"
        value={current.scheduleUpdatedAt}
      />
      <fieldset>
        <legend className="text-lg font-semibold">Semana</legend>
        <p className="mt-1 text-sm text-neutral-700">
          Sem início e fim, o dia fica fechado.
        </p>
        <div className="mt-3 space-y-4">
          {WEEKDAY_ORDER.map((weekday) => {
            const day = days[weekday]!;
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
                  {isOpen(day) ? "Aberto" : "Fechado"}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-3">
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
      <button
        type="submit"
        disabled={isPending}
        className="block w-full rounded-lg bg-neutral-900 px-4 py-3 text-center text-base font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-60"
      >
        {isPending ? "Salvando..." : "Salvar horários"}
      </button>
    </form>
  );
}
