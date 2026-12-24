import { weekdayOf } from "@/lib/business-date";

/** 0 is Sunday. */
export const WEEKDAYS = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado",
] as const;

/** `2026-12-29` becomes "terça-feira, 29/12". */
export function dayLabel(date: string): string {
  return `${WEEKDAYS[weekdayOf(date)]}, ${date.slice(8)}/${date.slice(5, 7)}`;
}

/** How the agent writes a booking, which `confirmation.ts` reads again. */
export function describeBooking(booking: {
  procedure: string;
  professional: string;
  date: string;
  time: string;
}): string {
  const { procedure, professional, date, time } = booking;
  return `${procedure}, ${dayLabel(date)}, às ${time}, com ${professional}`;
}
