import { describe, expect, it } from "vitest";
import { addDays } from "./business-date";
import { isHoliday } from "./holidays";

const FIXED = [
  "01-01",
  "04-21",
  "05-01",
  "09-07",
  "10-12",
  "11-02",
  "11-15",
  "11-20",
  "12-25",
];

describe("isHoliday", () => {
  // Good Friday is two days before Easter.
  it.each([
    [2026, "2026-04-05"],
    [2027, "2027-03-28"],
  ])("has exactly the national holidays of %i", (year, easter) => {
    const days = Array.from({ length: 365 }, (_, day) =>
      addDays(`${year}-01-01`, day),
    );

    expect(days.filter(isHoliday)).toEqual(
      [...FIXED.map((day) => `${year}-${day}`), addDays(easter, -2)].sort(),
    );
  });

  it("refuses the days around Christmas", () => {
    expect(isHoliday("2026-12-24")).toBe(false);
    expect(isHoliday("2026-12-26")).toBe(false);
  });
});
