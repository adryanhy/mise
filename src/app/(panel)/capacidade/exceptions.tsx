"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { isBusinessDate, weekdayOf } from "@/lib/business-date";
import type { CapacityMode, WeekdaySchedule } from "@/lib/validation/schedule";
import {
  dayStatus,
  formatBusinessDate,
  MODE_UNITS,
} from "@/lib/validation/schedule-form";
import { primaryClass, secondaryClass } from "../catalogo/styles";
import { Field, inputProps } from "../field";
import { removeException, saveException, type ExceptionState } from "./actions";

type Exception = { date: string; capacity: number };

export function Exceptions({
  exceptions,
  weekdays,
  capacityMode,
  today,
}: {
  exceptions: Exception[];
  weekdays: WeekdaySchedule[];
  capacityMode: CapacityMode;
  today: string;
}) {
  const [date, setDate] = useState("");
  const [capacity, setCapacity] = useState("");
  const [state, formAction, isPending] = useActionState(
    async (previous: ExceptionState, formData: FormData) => {
      const result = await saveException(previous, formData);
      if (result?.status === "saved") {
        setDate("");
        setCapacity("");
      }
      return result;
    },
    null,
  );
  const form = useRef<HTMLFormElement>(null);
  const errors = state?.status === "invalid" ? state.errors : {};
  const hasErrors = Object.keys(errors).length > 0;

  useEffect(() => {
    if (!hasErrors) return;
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [hasErrors, state]);

  const noService = (value: string) => {
    const day = weekdays.find(({ weekday }) => weekday === weekdayOf(value));
    return !day || dayStatus(day) === "NO_SERVICE";
  };
  // While typing, the browser gives partial years such as 0002.
  const typed = isBusinessDate(date) ? date : null;
  const existing = typed && exceptions.find((item) => item.date === typed);
  const dateHint = !typed
    ? "De hoje em diante. O limite vale só nesta data e não muda o horário."
    : noService(typed)
      ? "Este dia da semana está sem atendimento: a exceção não abre a data."
      : existing
        ? `Esta data já tem limite ${existing.capacity}. Salvar substitui.`
        : "O limite vale só nesta data e não muda o horário.";
  const [one, many] = MODE_UNITS[capacityMode];

  return (
    <section aria-labelledby="exceptions" className="mt-10">
      <h2 id="exceptions" className="text-lg font-semibold">
        Exceções por data
      </h2>
      <p className="mt-1 text-sm text-neutral-700">
        Use para um feriado, uma folga ou um dia com mais produção. Limite 0
        fecha a data.
      </p>
      <form
        ref={form}
        action={formAction}
        noValidate
        className="mt-3 grid grid-cols-2 gap-3"
      >
        <div className="col-span-2 sm:col-span-1">
          <Field id="date" label="Data" hint={dateHint} error={errors.date}>
            <input
              {...inputProps("date", { hint: true, error: errors.date })}
              type="date"
              name="date"
              min={today}
              value={date}
              onChange={(event) => setDate(event.target.value)}
              required
            />
          </Field>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <Field id="capacity" label="Limite" error={errors.capacity}>
            <input
              {...inputProps("capacity", { error: errors.capacity })}
              name="capacity"
              inputMode="numeric"
              autoComplete="off"
              value={capacity}
              onChange={(event) => setCapacity(event.target.value)}
              required
            />
          </Field>
        </div>
        <div
          role="alert"
          className="col-span-2 text-sm font-medium text-red-700"
        >
          {!isPending && hasErrors && errors.form ? <p>{errors.form}</p> : null}
        </div>
        <p
          role="status"
          className="col-span-2 text-sm font-medium text-green-800"
        >
          {!isPending && state?.status === "saved"
            ? `Exceção de ${formatBusinessDate(state.date)} salva.`
            : null}
        </p>
        <button
          type="submit"
          disabled={isPending}
          className={`col-span-2 ${primaryClass}`}
        >
          {isPending ? "Salvando..." : "Salvar exceção"}
        </button>
      </form>

      {exceptions.length === 0 ? (
        <p className="mt-4 text-base">Nenhuma exceção de hoje em diante.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {exceptions.map((item) => (
            <li
              key={item.date}
              className="flex flex-wrap items-center gap-3 rounded-lg border border-neutral-300 p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium">{formatBusinessDate(item.date)}</p>
                <p className="text-sm text-neutral-700">
                  {noService(item.date)
                    ? "Não abre: este dia da semana está sem atendimento."
                    : item.capacity === 0
                      ? "Fechado nesta data."
                      : `Até ${item.capacity} ${item.capacity === 1 ? one : many} nesta data.`}
                </p>
              </div>
              <RemoveButton date={item.date} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RemoveButton({ date }: { date: string }) {
  const [state, formAction, isPending] = useActionState(removeException, null);
  const label = formatBusinessDate(date);

  return (
    <form action={formAction}>
      <input type="hidden" name="date" value={date} />
      <button
        type="submit"
        disabled={isPending}
        aria-label={`Remover a exceção de ${label}`}
        className={secondaryClass}
      >
        {isPending ? "Removendo..." : "Remover"}
      </button>
      {state?.status === "refused" && (
        <p role="alert" className="mt-1 text-sm font-medium text-red-700">
          {state.message}
        </p>
      )}
    </form>
  );
}
