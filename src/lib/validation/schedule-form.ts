import { weekdayOf } from "../business-date";
import type { CapacityMode, OverLimitDate, WeekdaySchedule } from "./schedule";

/** What the screen shows and sends: always text, as the browser has it. */
export type WeekdayForm = {
  capacity: string;
  opensAt: string;
  closesAt: string;
};

export type ScheduleForm = {
  capacityMode: string;
  scheduleUpdatedAt: string;
  /** Always 7, from Sunday (0). */
  weekdays: WeekdayForm[];
};

export type ExceptionForm = { date: string; capacity: string };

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

export const MODE_UNITS: Record<CapacityMode, [string, string]> = {
  orders: ["encomenda", "encomendas"],
  units: ["unidade", "unidades"],
};

const asText = (value: FormDataEntryValue | null) =>
  typeof value === "string" ? value : "";

export function toScheduleForm(settings: {
  capacityMode: CapacityMode;
  weekdays: WeekdaySchedule[];
  scheduleUpdatedAt: string;
}): ScheduleForm {
  const saved = new Map(settings.weekdays.map((day) => [day.weekday, day]));
  return {
    capacityMode: settings.capacityMode,
    scheduleUpdatedAt: settings.scheduleUpdatedAt,
    weekdays: WEEKDAYS.map((weekday) => {
      const day = saved.get(weekday);
      return {
        capacity: day?.capacity == null ? "" : String(day.capacity),
        opensAt: day?.opensAt ?? "",
        closesAt: day?.closesAt ?? "",
      };
    }),
  };
}

export function readScheduleForm(formData: FormData): ScheduleForm {
  const read = (field: string) => asText(formData.get(field));
  return {
    capacityMode: read("capacityMode"),
    scheduleUpdatedAt: read("scheduleUpdatedAt"),
    weekdays: WEEKDAYS.map((weekday) => ({
      capacity: read(`capacity-${weekday}`),
      opensAt: read(`opensAt-${weekday}`),
      closesAt: read(`closesAt-${weekday}`),
    })),
  };
}

// NaN is not valid in the schema, which has the message of the field.
const toCapacity = (text: string) =>
  /^\d{1,6}$/.test(text.trim()) ? Number(text) : NaN;

/** Turns the text of the form into the input of `scheduleSettingsSchema`. */
export function toScheduleInput(
  form: ScheduleForm,
  confirmedOverLimit?: OverLimitDate[],
) {
  return {
    capacityMode: form.capacityMode,
    scheduleUpdatedAt: form.scheduleUpdatedAt,
    weekdays: form.weekdays.map((day, weekday) => ({
      weekday,
      capacity: day.capacity.trim() === "" ? null : toCapacity(day.capacity),
      opensAt: day.opensAt === "" ? null : day.opensAt,
      closesAt: day.closesAt === "" ? null : day.closesAt,
    })),
    ...(confirmedOverLimit && { confirmedOverLimit }),
  };
}

/**
 * The list that the user confirmed, sent back as JSON. Anything else counts as
 * no confirmation: the server then shows its list again.
 */
export function readConfirmedOverLimit(
  formData: FormData,
): OverLimitDate[] | undefined {
  const text = asText(formData.get("confirmedOverLimit"));
  if (!text) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? (value as OverLimitDate[]) : undefined;
  } catch {
    return undefined;
  }
}

export function readExceptionForm(formData: FormData): ExceptionForm {
  return {
    date: asText(formData.get("date")),
    capacity: asText(formData.get("capacity")),
  };
}

export function toExceptionInput(form: ExceptionForm) {
  return { date: form.date, capacity: toCapacity(form.capacity) };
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
  if (["capacityMode", "date", "capacity"].includes(field)) return field;
  return "form";
}

export type DayStatus =
  /** Without a limit or without hours: not even an exception opens it. */
  | "NO_SERVICE"
  /** Limit 0 with hours: closed, but an exception can open a date. */
  | "CLOSED"
  | "OPEN";

export function dayStatus(day: {
  capacity: number | null;
  opensAt: string | null;
  closesAt: string | null;
}): DayStatus {
  if (day.capacity === null || !day.opensAt || !day.closesAt) {
    return "NO_SERVICE";
  }
  return day.capacity === 0 ? "CLOSED" : "OPEN";
}

/** The same status, from what is typed in the form. */
export function formDayStatus(day: WeekdayForm): DayStatus {
  const capacity = toCapacity(day.capacity);
  // The save refuses these hours, so the day cannot open with them.
  if (day.opensAt && day.closesAt && day.opensAt >= day.closesAt) {
    return "NO_SERVICE";
  }
  return dayStatus({
    capacity: Number.isNaN(capacity) ? null : capacity,
    opensAt: day.opensAt || null,
    closesAt: day.closesAt || null,
  });
}

/** Whether the saved schedule opens at least one date for the bot. */
export function takesOrders(
  weekdays: WeekdaySchedule[],
  exceptions: { date: string; capacity: number }[],
): boolean {
  const status = new Map(weekdays.map((day) => [day.weekday, dayStatus(day)]));
  return (
    [...status.values()].includes("OPEN") ||
    exceptions.some(
      ({ date, capacity }) =>
        capacity > 0 && status.get(weekdayOf(date)) !== "NO_SERVICE",
    )
  );
}

/** "Terça, 15/12/2026". */
export function formatBusinessDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${WEEKDAY_NAMES[weekdayOf(date)]}, ${day}/${month}/${year}`;
}
