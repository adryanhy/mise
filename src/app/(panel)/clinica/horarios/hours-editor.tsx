"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/toast";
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
import { updateHours } from "../../demo-actions";
import { Field, inputProps } from "../../field";
import { EditForm, NOT_SAVED, SAVED } from "../edit-form";
import { savedHref } from "../saved-row";

type Problem = FormErrors | "conflict" | "save" | null;

export function HoursEditor({ current }: { current: ScheduleForm }) {
  const router = useRouter();
  const showToast = useToast();
  const [days, setDays] = useState(current.weekdays);
  // The version that this form started from: a newer one must not replace it.
  const [version] = useState(current.scheduleUpdatedAt);
  const [problem, setProblem] = useState<Problem>(null);
  const [isSaving, setIsSaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const errors = problem && typeof problem === "object" ? problem : {};

  useEffect(() => {
    if (!problem || typeof problem !== "object") return;
    form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [problem]);

  async function save() {
    const input = toScheduleInput({
      scheduleUpdatedAt: version,
      weekdays: days,
    });
    const parsed = scheduleSettingsSchema.safeParse(input);
    if (!parsed.success) {
      setProblem(toFormErrors(parsed.error.issues));
      return;
    }
    setProblem(null);
    setIsSaving(true);
    const result = await updateHours(input).catch(() => null);
    if (result?.ok) {
      showToast(SAVED);
      // The way back does not go through this screen again.
      router.replace(savedHref("/clinica", "horarios"));
      return;
    }
    setIsSaving(false);
    if (!result) setProblem("save");
    else if (result.reason === "CONFLICT") setProblem("conflict");
    else setProblem(toFormErrors(result.issues));
  }

  function change(weekday: number, field: keyof WeekdayForm, value: string) {
    setDays((list) =>
      list.map((day, index) =>
        index === weekday ? { ...day, [field]: value } : day,
      ),
    );
  }

  return (
    <EditForm
      ref={form}
      title="Horários"
      backHref="/clinica"
      isSaving={isSaving}
      error={
        problem === "save" ? (
          NOT_SAVED
        ) : problem === "conflict" ? (
          <>
            Nada foi salvo. Os horários mudaram em outra aba ou aparelho.{" "}
            {/* A full load, so that the form starts again. */}
            <a href="/clinica/horarios" className="underline">
              Carregar a versão nova
            </a>
          </>
        ) : (
          problem &&
          (errors.form ?? "Nada foi salvo. Corrija os campos indicados.")
        )
      }
      onSave={save}
    >
      <p className="text-cap text-muted">
        O agente só oferece horários dentro destes. Sem início e fim, o dia fica
        fechado.
      </p>
      {days.every(isClosed) && (
        <p className="mt-3 rounded-item bg-pend-bg p-4 text-pend-ink">
          Nenhum dia aberto. Se salvar assim, o agente não oferece nenhum
          horário.
        </p>
      )}
      <div className="mt-3 space-y-3">
        {WEEKDAY_ORDER.map((weekday) => {
          const day = days[weekday]!;
          const id = (field: string) => `${field}-${weekday}`;
          const input = (field: keyof WeekdayForm) => ({
            ...inputProps(id(field), { error: errors[id(field)] }),
            value: day[field],
            onChange: (event: { target: { value: string } }) =>
              change(weekday, field, event.target.value),
          });
          return (
            <fieldset
              key={weekday}
              className="rounded-block bg-surface-2 px-[16px] py-3"
            >
              <legend className="float-left font-bold">
                {WEEKDAY_NAMES[weekday]}
              </legend>
              <p className="text-right text-cap font-bold text-muted">
                {dayLabel(day)}
              </p>
              {/* One below the other when the letters are very large. */}
              <div className="clear-both grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-3 pt-2">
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
    </EditForm>
  );
}

const isClosed = ({ opensAt, closesAt }: WeekdayForm) => !opensAt && !closesAt;

function dayLabel(day: WeekdayForm): string {
  if (isOpen(day)) return "Aberto";
  if (isClosed(day)) return "Fechado";
  return day.opensAt && day.closesAt
    ? "O fim precisa ser depois do início."
    : "Confira o horário";
}
