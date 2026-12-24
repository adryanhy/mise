/** Every date and time of the business is read in this zone. */
export const BUSINESS_TIME_ZONE = "America/Sao_Paulo";

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** A calendar date, as `YYYY-MM-DD`, that exists. */
export function isBusinessDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [match[1], match[2], match[3]].map(Number) as [
    number,
    number,
    number,
  ];
  // Date.UTC moves the years 0 to 99 to the 1900s, so they fail here too.
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** A time of the day, as `HH:MM`. */
export function isBusinessTime(value: string): boolean {
  return TIME.test(value);
}

/** Date and time in São Paulo at the instant `now`, whatever the zone of the server. */
export function businessNow(now: Date): { date: string; time: string } {
  const values: Record<string, string> = {};
  for (const { type, value } of parts.formatToParts(now)) values[type] = value;
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}`,
  };
}

/** The instant when it is `date` and `time` in São Paulo. */
export function businessInstant(date: string, time: string): Date {
  if (!isBusinessTime(time)) throw new RangeError("Invalid business time");
  const wall = toDbDate(date).getTime() + minutesOf(time) * 60_000;
  // What the clock in São Paulo shows at that instant in UTC gives the offset.
  const shown = businessNow(new Date(wall));
  const offset =
    toDbDate(shown.date).getTime() + minutesOf(shown.time) * 60_000 - wall;
  return new Date(wall - offset);
}

/** Minutes since midnight of a time as `HH:MM`. */
export function minutesOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

/** Calendar days after `date`, or before it when `days` is negative. */
export function addDays(date: string, days: number): string {
  const time = toDbDate(date).getTime() + days * 86_400_000;
  return new Date(time).toISOString().slice(0, 10);
}

/** 0 is Sunday. */
export function weekdayOf(date: string): number {
  return toDbDate(date).getUTCDay();
}

/** The value that Prisma uses for a `date` column: midnight in UTC. */
export function toDbDate(date: string): Date {
  if (!isBusinessDate(date)) throw new RangeError("Invalid business date");
  return new Date(`${date}T00:00:00.000Z`);
}

export function fromDbDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** The value that Prisma uses for a `time` column: that time on 1970-01-01, in UTC. */
export function toDbTime(time: string): Date {
  if (!isBusinessTime(time)) throw new RangeError("Invalid business time");
  return new Date(`1970-01-01T${time}:00.000Z`);
}

export function fromDbTime(value: Date): string {
  return value.toISOString().slice(11, 16);
}
