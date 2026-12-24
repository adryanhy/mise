import { describe, expect, it } from "vitest";
import {
  scheduleSettingsSchema,
  weekdayScheduleSchema,
  type ScheduleSettingsInput,
} from "./schedule";

const open = { opensAt: "09:00", closesAt: "18:00" };
const closed = { opensAt: null, closesAt: null };
const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  ...(weekday === 0 ? closed : open),
}));
const settings: ScheduleSettingsInput = {
  weekdays: week,
  scheduleUpdatedAt: "2026-12-14T12:00:00.000Z",
};

const messages = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map(({ message }) => message);

describe("weekdayScheduleSchema", () => {
  it.each([
    { weekday: 0, ...open },
    { weekday: 6, ...closed },
    { weekday: 1, opensAt: "00:00", closesAt: "23:59" },
    { weekday: 1, opensAt: "08:00", closesAt: "08:01" },
  ])("accepts %j", (day) => {
    expect(weekdayScheduleSchema.parse(day)).toEqual(day);
  });

  it.each([
    [{ opensAt: "9:00" }, "Informe a hora como 09:00."],
    [{ closesAt: "24:00" }, "Informe a hora como 09:00."],
    [{ opensAt: null }, "Preencha início e fim, ou deixe os dois vazios."],
    [{ closesAt: null }, "Preencha início e fim, ou deixe os dois vazios."],
    [{ closesAt: "09:00" }, "O fim precisa ser depois do início."],
    [{ closesAt: "08:59" }, "O fim precisa ser depois do início."],
    [{ weekday: 7 }, "Recarregue a página e tente de novo."],
  ])("refuses %j", (change, message) => {
    const result = weekdayScheduleSchema.safeParse({
      weekday: 1,
      ...open,
      ...change,
    });

    expect(messages(result)).toEqual([message]);
  });
});

describe("scheduleSettingsSchema", () => {
  it("accepts the whole week", () => {
    expect(scheduleSettingsSchema.parse(settings)).toEqual(settings);
  });

  it.each([
    ["six days", week.slice(1)],
    ["eight days", [...week, week[0]]],
    ["a repeated day", [...week.slice(1), { ...week[1]!, weekday: 1 }]],
  ])("refuses %s", (_what, weekdays) => {
    expect(
      scheduleSettingsSchema.safeParse({ ...settings, weekdays }).success,
    ).toBe(false);
  });

  it("refuses a version that is not a date", () => {
    expect(
      scheduleSettingsSchema.safeParse({
        ...settings,
        scheduleUpdatedAt: "ontem",
      }).success,
    ).toBe(false);
  });
});
