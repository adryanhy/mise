import { describe, expect, it } from "vitest";
import {
  dayNumber,
  longDate,
  onWeekday,
  shortDate,
  untilText,
  weekdayShort,
} from "./day-text";

describe("the texts of a day", () => {
  it("writes the date of the header, the strip and the button", () => {
    expect(longDate("2026-12-24")).toBe("Quinta, 24 de dezembro");
    expect(longDate("2027-01-02")).toBe("Sábado, 2 de janeiro");
    expect(shortDate("2027-01-02")).toBe("sáb, 02/01");
    expect(weekdayShort("2026-12-24")).toBe("Qui");
    expect(dayNumber("2027-01-02")).toBe(2);
  });

  it.each([
    ["2026-12-26", "no sábado"],
    ["2026-12-27", "no domingo"],
    ["2026-12-28", "na segunda"],
    ["2026-12-29", "na terça"],
  ])("agrees with the weekday of %s", (date, text) => {
    expect(onWeekday(date)).toBe(text);
  });
});

describe("untilText", () => {
  const MINUTE = 60_000;
  it.each([
    [1, "em 1 min"],
    [17.2 * MINUTE, "em 18 min"],
    [59.5 * MINUTE, "em 1 h"],
    [80 * MINUTE, "em 1 h 20 min"],
    [120 * MINUTE, "em 2 h"],
  ])("%d ms is %s", (ms, text) => {
    expect(untilText(ms)).toBe(text);
  });
});
