import { z } from "zod";
import { isBusinessTime } from "../business-date";

const TIME = "Informe a hora como 09:00.";
const RELOAD = "Recarregue a página e tente de novo.";

const time = z.string(TIME).refine(isBusinessTime, TIME);

/** One day of the week. 0 is Sunday. Without hours, it is closed. */
export const weekdayScheduleSchema = z
  .object({
    weekday: z.int(RELOAD).min(0, RELOAD).max(6, RELOAD),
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

export const scheduleSettingsSchema = z.object({
  weekdays: z
    .array(weekdayScheduleSchema)
    .length(7, RELOAD)
    .refine(
      (days) => new Set(days.map(({ weekday }) => weekday)).size === 7,
      RELOAD,
    ),
  /** Version of the schedule that the user saw. */
  scheduleUpdatedAt: z.iso.datetime(RELOAD),
});

export type ScheduleSettingsInput = z.input<typeof scheduleSettingsSchema>;
