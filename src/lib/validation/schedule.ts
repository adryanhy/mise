import { z } from "zod";
import { isBusinessDate, isBusinessTime } from "../business-date";

export const CAPACITY_MODES = ["orders", "units"] as const;
export type CapacityMode = (typeof CAPACITY_MODES)[number];

/** Far above what one store makes in a day, and far below the integer limits. */
export const MAX_CAPACITY = 100_000;

const CAPACITY = "Informe um limite de 0 a 100.000, sem casas decimais.";
const TIME = "Informe a hora como 09:00.";
const DATE = "Informe uma data válida.";
const RELOAD = "Recarregue a página e tente de novo.";

const capacity = z.int(CAPACITY).min(0, CAPACITY).max(MAX_CAPACITY, CAPACITY);
const time = z.string(TIME).refine(isBusinessTime, TIME);
export const businessDateSchema = z.string(DATE).refine(isBusinessDate, DATE);

/** One day of the week. 0 is Sunday. Without capacity or hours, it is closed. */
export const weekdayScheduleSchema = z
  .object({
    weekday: z.int(RELOAD).min(0, RELOAD).max(6, RELOAD),
    capacity: capacity.nullable(),
    opensAt: time.nullable(),
    closesAt: time.nullable(),
  })
  .refine(
    ({ opensAt, closesAt }) => (opensAt === null) === (closesAt === null),
    {
      path: ["closesAt"],
      message: "Preencha início e fim, ou deixe os dois vazios.",
    },
  )
  .refine(
    // Both have the format HH:MM, so the text order is the time order.
    // An invalid time already has its own message.
    ({ opensAt, closesAt }) =>
      opensAt === null ||
      closesAt === null ||
      !isBusinessTime(opensAt) ||
      !isBusinessTime(closesAt) ||
      opensAt < closesAt,
    { path: ["closesAt"], message: "O fim precisa ser depois do início." },
  );

export type WeekdaySchedule = z.output<typeof weekdayScheduleSchema>;

/** A future date that would stay above its limit. */
export const overLimitDateSchema = z.object({
  date: businessDateSchema,
  used: z.int().min(0),
  capacity: z.int().min(0),
});

export type OverLimitDate = z.output<typeof overLimitDateSchema>;

export const scheduleSettingsSchema = z.object({
  capacityMode: z.enum(CAPACITY_MODES, "Escolha como contar as vagas."),
  weekdays: z
    .array(weekdayScheduleSchema)
    .length(7, RELOAD)
    .refine(
      (days) => new Set(days.map(({ weekday }) => weekday)).size === 7,
      RELOAD,
    ),
  /** Version of the schedule that the user saw. */
  scheduleUpdatedAt: z.iso.datetime(RELOAD),
  /**
   * Dates above the limit with the new mode, as the user confirmed them. Needed
   * only when the mode changes, and must match the list on the server.
   */
  // Well above the 91 dates that the search can return.
  confirmedOverLimit: z.array(overLimitDateSchema).max(1000).optional(),
});

export type ScheduleSettingsInput = z.input<typeof scheduleSettingsSchema>;

export const capacityExceptionSchema = z.object({
  date: businessDateSchema,
  capacity,
});

export type CapacityExceptionInput = z.input<typeof capacityExceptionSchema>;

export const removeCapacityExceptionSchema = z.object({
  date: businessDateSchema,
});
