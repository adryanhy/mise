import type { WeekdaySchedule } from "./schedule";

/** What the screen shows and sends: always text, as the browser has it. */
export type WeekdayForm = {
  opensAt: string;
  closesAt: string;
};

export type ScheduleForm = {
  scheduleUpdatedAt: string;
  /** Always 7, from Sunday (0). */
  weekdays: WeekdayForm[];
};

/** The first message of each field, under the name that the form uses. */
export type FormErrors = Partial<Record<string, string>>;

export const WEEKDAY_NAMES = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
] as const;

/** Monday first, as the week is read in Brazil. */
export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

export function toScheduleForm(settings: {
  weekdays: WeekdaySchedule[];
  scheduleUpdatedAt: string;
}): ScheduleForm {
  const saved = new Map(settings.weekdays.map((day) => [day.weekday, day]));
  return {
    scheduleUpdatedAt: settings.scheduleUpdatedAt,
    weekdays: WEEKDAYS.map((weekday) => {
      const day = saved.get(weekday);
      return {
        opensAt: day?.opensAt ?? "",
        closesAt: day?.closesAt ?? "",
      };
    }),
  };
}

export function readScheduleForm(formData: FormData): ScheduleForm {
  const read = (field: string) => {
    const value = formData.get(field);
    return typeof value === "string" ? value : "";
  };
  return {
    scheduleUpdatedAt: read("scheduleUpdatedAt"),
    weekdays: WEEKDAYS.map((weekday) => ({
      opensAt: read(`opensAt-${weekday}`),
      closesAt: read(`closesAt-${weekday}`),
    })),
  };
}

/** Turns the text of the form into the input of `scheduleSettingsSchema`. */
export function toScheduleInput(form: ScheduleForm) {
  return {
    scheduleUpdatedAt: form.scheduleUpdatedAt,
    weekdays: form.weekdays.map((day, weekday) => ({
      weekday,
      opensAt: day.opensAt || null,
      closesAt: day.closesAt || null,
    })),
  };
}

/** Maps the paths of the schemas to the names of the inputs. */
export function toFormErrors(
  issues: readonly { path: PropertyKey[]; message: string }[],
): FormErrors {
  const errors: FormErrors = {};
  for (const { path, message } of issues) {
    errors[toFormField(path.map(String))] ??= message;
  }
  return errors;
}

function toFormField([field = "", index, dayField]: string[]): string {
  if (field === "weekdays" && index !== undefined && dayField) {
    return `${dayField}-${index}`;
  }
  return "form";
}

/** Whether the typed hours open the day. The save refuses the wrong order. */
export function isOpen({ opensAt, closesAt }: WeekdayForm): boolean {
  return opensAt !== "" && closesAt !== "" && opensAt < closesAt;
}
