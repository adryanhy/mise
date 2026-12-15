import { describe, expect, it } from "vitest";
import {
  capacityExceptionSchema,
  scheduleSettingsSchema,
  weekdayScheduleSchema,
  type ScheduleSettingsInput,
} from "./schedule";

const open = { capacity: 5, opensAt: "09:00", closesAt: "18:00" };
const closed = { capacity: null, opensAt: null, closesAt: null };
const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  ...(weekday === 0 ? closed : open),
}));
const settings: ScheduleSettingsInput = {
  capacityMode: "units",
  weekdays: week,
  scheduleUpdatedAt: "2026-12-14T12:00:00.000Z",
};

const messages = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map(({ message }) => message);

describe("weekdayScheduleSchema", () => {
  it.each([
    { weekday: 0, ...open },
    { weekday: 6, ...closed },
    { weekday: 1, capacity: 0, opensAt: "00:00", closesAt: "23:59" },
    { weekday: 1, capacity: 100_000, opensAt: null, closesAt: null },
    { weekday: 1, capacity: null, opensAt: "08:00", closesAt: "08:01" },
  ])("accepts %j", (day) => {
    expect(weekdayScheduleSchema.parse(day)).toEqual(day);
  });

  it.each([
    [{ capacity: -1 }, "Informe um limite de 0 a 100.000, sem casas decimais."],
    [
      { capacity: 1.5 },
      "Informe um limite de 0 a 100.000, sem casas decimais.",
    ],
    [
      { capacity: 100_001 },
      "Informe um limite de 0 a 100.000, sem casas decimais.",
    ],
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
  it("accepts the whole week, without a confirmation", () => {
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

  it.each([{ capacityMode: "weight" }, { scheduleUpdatedAt: "ontem" }])(
    "refuses %j",
    (change) => {
      expect(
        scheduleSettingsSchema.safeParse({ ...settings, ...change }).success,
      ).toBe(false);
    },
  );
});

describe("confirmedOverLimit", () => {
  const dates = (length: number) =>
    Array.from({ length }, () => ({
      date: "2027-01-05",
      used: 2,
      capacity: 1,
    }));

  it("accepts up to 1000 dates", () => {
    expect(
      scheduleSettingsSchema.safeParse({
        ...settings,
        confirmedOverLimit: dates(1000),
      }).success,
    ).toBe(true);
  });

  it("refuses 1001 dates", () => {
    const result = scheduleSettingsSchema.safeParse({
      ...settings,
      confirmedOverLimit: dates(1001),
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map(({ path }) => path)).toEqual([
      ["confirmedOverLimit"],
    ]);
  });
});

describe("capacityExceptionSchema", () => {
  it("accepts zero, which closes the day", () => {
    const exception = { date: "2028-02-29", capacity: 0 };

    expect(capacityExceptionSchema.parse(exception)).toEqual(exception);
  });

  it.each([
    [{ date: "2027-02-29", capacity: 1 }, "Informe uma data válida."],
    [{ date: "29/02/2028", capacity: 1 }, "Informe uma data válida."],
    [
      { date: "2028-02-29", capacity: -1 },
      "Informe um limite de 0 a 100.000, sem casas decimais.",
    ],
  ])("refuses %j", (exception, message) => {
    expect(messages(capacityExceptionSchema.safeParse(exception))).toEqual([
      message,
    ]);
  });
});
