import { weekdayOf } from "@/lib/business-date";

export type Unavailable =
  /** The date, or the time on the same day, has passed. */
  | "PAST"
  /** Without hours. */
  | "CLOSED"
  /** The time is not between the opening and the closing, both included. */
  | "OUTSIDE_HOURS";

type Hours = { from: string; to: string };

export type SlotResult =
  { ok: true } | { ok: false; reason: Unavailable; hours?: Hours };

/** The saved hours by weekday. 0 is Sunday. */
export type Schedule = ReadonlyMap<
  number,
  { opensAt: string | null; closesAt: string | null }
>;

/** The hours of a date, or null when it is closed. */
export function dayOf(schedule: Schedule, date: string): Hours | null {
  const day = schedule.get(weekdayOf(date));
  if (!day?.opensAt || !day.closesAt) return null;
  return { from: day.opensAt, to: day.closesAt };
}

/** Pure, so that every rule is tested without a database. */
export function evaluateSlot(
  schedule: Schedule,
  now: { date: string; time: string },
  date: string,
  time?: string,
): SlotResult {
  if (date < now.date || (date === now.date && time && time <= now.time)) {
    return { ok: false, reason: "PAST" };
  }

  const hours = dayOf(schedule, date);
  if (!hours) return { ok: false, reason: "CLOSED" };
  if (time && (time < hours.from || time > hours.to)) {
    return { ok: false, reason: "OUTSIDE_HOURS", hours };
  }
  // Without a time, today counts only while a later time is left.
  if (!time && date === now.date && hours.to <= now.time) {
    return { ok: false, reason: "PAST" };
  }
  return { ok: true };
}
