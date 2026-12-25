import { describe, expect, it } from "vitest";
import {
  dayNumber,
  longDate,
  nearDay,
  onWeekday,
  shortDate,
  untilText,
  weekHours,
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

describe("nearDay", () => {
  it.each([
    ["2026-12-24", "hoje"],
    ["2026-12-26", "sábado"],
    ["2026-12-30", "quarta"],
    // The same weekday again would look like today.
    ["2026-12-31", "qui, 31/12"],
    ["2026-12-23", "qua, 23/12"],
  ])("says %s from Thursday 24", (date, text) => {
    expect(nearDay(date, "2026-12-24")).toBe(text);
  });
});

describe("weekHours", () => {
  const week = (hours: Record<number, [string, string]>) =>
    [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      opensAt: hours[weekday]?.[0] ?? null,
      closesAt: hours[weekday]?.[1] ?? null,
    }));
  const long: [string, string] = ["09:00", "19:00"];
  const short: [string, string] = ["08:30", "13:00"];

  it.each([
    [
      { 1: long, 2: long, 3: long, 4: long, 5: long, 6: short },
      "Seg a sex, 9h às 19h · sáb, 8h30 às 13h",
    ],
    [{ 1: long, 2: long, 4: long }, "Seg e ter, 9h às 19h · qui, 9h às 19h"],
    [{ 0: short, 6: short }, "Sáb e dom, 8h30 às 13h"],
    [{}, "Nenhum dia aberto"],
  ])("writes the week %#", (hours, text) => {
    expect(weekHours(week(hours))).toBe(text);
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
