// The national holidays, with Good Friday. Carnival and Corpus Christi are
// optional days off, so they stay out. Add each new year here: a date of a year
// that is not in the list counts as a normal day.
const HOLIDAYS: ReadonlySet<string> = new Set([
  "2026-01-01",
  "2026-04-03",
  "2026-04-21",
  "2026-05-01",
  "2026-09-07",
  "2026-10-12",
  "2026-11-02",
  "2026-11-15",
  "2026-11-20",
  "2026-12-25",
  "2027-01-01",
  "2027-03-26",
  "2027-04-21",
  "2027-05-01",
  "2027-09-07",
  "2027-10-12",
  "2027-11-02",
  "2027-11-15",
  "2027-11-20",
  "2027-12-25",
]);

/** `date` as `YYYY-MM-DD`. */
export function isHoliday(date: string): boolean {
  return HOLIDAYS.has(date);
}
