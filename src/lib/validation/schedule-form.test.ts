import { describe, expect, it } from "vitest";
import { scheduleSettingsSchema } from "./schedule";
import {
  isOpen,
  readScheduleForm,
  toFormErrors,
  toScheduleForm,
  toScheduleInput,
  type ScheduleForm,
} from "./schedule-form";

const VERSION = "2026-01-02T03:04:05.678Z";
const closed = { opensAt: null, closesAt: null };
const week = (day: (weekday: number) => object) =>
  [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    ...closed,
    ...day(weekday),
  }));

const scheduleForm = (): ScheduleForm => ({
  scheduleUpdatedAt: VERSION,
  weekdays: Array.from({ length: 7 }, () => ({ opensAt: "", closesAt: "" })),
});

describe("toScheduleForm", () => {
  it("shows a closed day as empty text", () => {
    const form = toScheduleForm({
      scheduleUpdatedAt: VERSION,
      weekdays: week((weekday) =>
        weekday === 1 ? { opensAt: "09:00", closesAt: "18:00" } : {},
      ),
    });

    expect(form.weekdays).toHaveLength(7);
    expect(form.weekdays[0]).toEqual({ opensAt: "", closesAt: "" });
    expect(form.weekdays[1]).toEqual({ opensAt: "09:00", closesAt: "18:00" });
  });
});

describe("readScheduleForm and toScheduleInput", () => {
  it("reads the seven days by weekday, and ignores other fields", () => {
    const data = new FormData();
    data.set("scheduleUpdatedAt", VERSION);
    data.set("opensAt-3", "08:30");
    data.set("closesAt-3", "17:00");
    data.set("storeId", "forged");
    data.set("opensAt-7", "08:00");

    const input = toScheduleInput(readScheduleForm(data));

    expect(input).toEqual({
      scheduleUpdatedAt: VERSION,
      weekdays: week((weekday) =>
        weekday === 3 ? { opensAt: "08:30", closesAt: "17:00" } : {},
      ),
    });
    expect(scheduleSettingsSchema.safeParse(input).success).toBe(true);
  });

  it("puts the errors of the hours under the field of the day", () => {
    const form = scheduleForm();
    form.weekdays[4] = { opensAt: "abc", closesAt: "18:00" };
    form.weekdays[5] = { opensAt: "18:00", closesAt: "09:00" };
    form.weekdays[6] = { opensAt: "09:00", closesAt: "" };

    const result = scheduleSettingsSchema.safeParse(toScheduleInput(form));

    expect(toFormErrors(result.error!.issues)).toEqual({
      "opensAt-4": "Informe a hora como 09:00.",
      "closesAt-5": "O fim precisa ser depois do início.",
      "closesAt-6": "Preencha início e fim, ou deixe os dois vazios.",
    });
  });

  it("puts an unknown path under the form", () => {
    expect(
      toFormErrors([
        { path: ["scheduleUpdatedAt"], message: "Recarregue." },
        { path: ["weekdays"], message: "Outra." },
      ]),
    ).toEqual({ form: "Recarregue." });
  });
});

describe("isOpen", () => {
  it.each([
    ["09:00", "18:00", true],
    ["", "", false],
    ["09:00", "", false],
    ["", "18:00", false],
    ["18:00", "09:00", false],
    ["09:00", "09:00", false],
  ])("from %j to %j is %s", (opensAt, closesAt, open) => {
    expect(isOpen({ opensAt, closesAt })).toBe(open);
  });
});
