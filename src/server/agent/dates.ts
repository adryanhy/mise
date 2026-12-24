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
