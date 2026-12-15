import { describe, expect, it } from "vitest";
import { capacityExceptionSchema, scheduleSettingsSchema } from "./schedule";
import {
  dayStatus,
  formatBusinessDate,
  formDayStatus,
  readConfirmedOverLimit,
  readExceptionForm,
  readScheduleForm,
  takesOrders,
  toExceptionInput,
  toFormErrors,
  toScheduleForm,
  toScheduleInput,
  type ScheduleForm,
} from "./schedule-form";

const VERSION = "2026-01-02T03:04:05.678Z";
const closed = { capacity: null, opensAt: null, closesAt: null };
const week = (day: (weekday: number) => object = () => closed) =>
  [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    ...closed,
    ...day(weekday),
  }));

function scheduleForm(changes: Partial<ScheduleForm> = {}): ScheduleForm {
  return {
    capacityMode: "orders",
    scheduleUpdatedAt: VERSION,
    weekdays: Array.from({ length: 7 }, () => ({
      capacity: "",
      opensAt: "",
      closesAt: "",
    })),
    ...changes,
  };
}

describe("toScheduleForm", () => {
  it("shows a closed day as empty text, and keeps 0", () => {
    const form = toScheduleForm({
      capacityMode: "units",
      scheduleUpdatedAt: VERSION,
      weekdays: week((weekday) =>
        weekday === 1
          ? { capacity: 0, opensAt: "09:00", closesAt: "18:00" }
          : {},
      ),
    });

    expect(form.capacityMode).toBe("units");
    expect(form.weekdays[0]).toEqual({
      capacity: "",
      opensAt: "",
      closesAt: "",
    });
    expect(form.weekdays[1]).toEqual({
      capacity: "0",
      opensAt: "09:00",
      closesAt: "18:00",
    });
  });
});

describe("readScheduleForm and toScheduleInput", () => {
  it("reads the seven days by weekday, and ignores other fields", () => {
    const data = new FormData();
    data.set("capacityMode", "units");
    data.set("scheduleUpdatedAt", VERSION);
    data.set("capacity-3", " 12 ");
    data.set("opensAt-3", "08:30");
    data.set("closesAt-3", "17:00");
    data.set("capacity-0", "0");
    data.set("storeId", "forged");
    data.set("capacity-7", "1");

    const input = toScheduleInput(readScheduleForm(data));

    expect(input).toEqual({
      capacityMode: "units",
      scheduleUpdatedAt: VERSION,
      weekdays: week((weekday) =>
        weekday === 3
          ? { capacity: 12, opensAt: "08:30", closesAt: "17:00" }
          : weekday === 0
            ? { capacity: 0 }
            : {},
      ),
    });
    expect(scheduleSettingsSchema.safeParse(input).success).toBe(true);
  });

  it.each(["-1", "1.5", "1e3", "abc", "1234567"])(
    "refuses the limit %j",
    (capacity) => {
      const form = scheduleForm();
      form.weekdays[2] = { capacity, opensAt: "", closesAt: "" };

      const result = scheduleSettingsSchema.safeParse(toScheduleInput(form));

      expect(result.success).toBe(false);
      expect(toFormErrors(result.error!.issues)).toEqual({
        "capacity-2": expect.any(String),
      });
    },
  );

  it("puts the errors of the hours under the field of the day", () => {
    const form = scheduleForm({ capacityMode: "weekly" });
    form.weekdays[5] = { capacity: "1", opensAt: "18:00", closesAt: "09:00" };
    form.weekdays[6] = { capacity: "1", opensAt: "09:00", closesAt: "" };

    const result = scheduleSettingsSchema.safeParse(toScheduleInput(form));

    expect(toFormErrors(result.error!.issues)).toEqual({
      capacityMode: expect.any(String),
      "closesAt-5": "O fim precisa ser depois do início.",
      "closesAt-6": "Preencha início e fim, ou deixe os dois vazios.",
    });
  });

  it("sends the confirmed list only when there is one", () => {
    const list = [{ date: "2026-12-15", used: 3, capacity: 2 }];

    expect(toScheduleInput(scheduleForm())).not.toHaveProperty(
      "confirmedOverLimit",
    );
    expect(toScheduleInput(scheduleForm(), list)).toMatchObject({
      confirmedOverLimit: list,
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

describe("readConfirmedOverLimit", () => {
  const read = (value?: string) => {
    const data = new FormData();
    if (value !== undefined) data.set("confirmedOverLimit", value);
    return readConfirmedOverLimit(data);
  };

  it("reads the list that the screen sent back", () => {
    const list = [{ date: "2026-12-15", used: 3, capacity: 2 }];
    expect(read(JSON.stringify(list))).toEqual(list);
    expect(read("[]")).toEqual([]);
  });

  it.each([undefined, "", "{", "{}", "1", "null"])(
    "counts %j as no confirmation",
    (value) => {
      expect(read(value)).toBeUndefined();
    },
  );

  it("leaves the check of each date to the schema", () => {
    const input = toScheduleInput(scheduleForm(), read('[{"date":"x"}]'));
    expect(scheduleSettingsSchema.safeParse(input).success).toBe(false);
  });
});

describe("exception form", () => {
  it("reads the date and the limit", () => {
    const data = new FormData();
    data.set("date", "2026-12-25");
    data.set("capacity", "0");
    data.set("storeId", "forged");

    const input = toExceptionInput(readExceptionForm(data));

    expect(input).toEqual({ date: "2026-12-25", capacity: 0 });
    expect(capacityExceptionSchema.safeParse(input).success).toBe(true);
  });

  it("refuses an empty limit and a bad date, under their fields", () => {
    const result = capacityExceptionSchema.safeParse(
      toExceptionInput({ date: "2026-02-30", capacity: "" }),
    );

    expect(toFormErrors(result.error!.issues)).toEqual({
      date: expect.any(String),
      capacity: expect.any(String),
    });
  });
});

describe("dayStatus", () => {
  it.each([
    [{ capacity: null, opensAt: "09:00", closesAt: "18:00" }, "NO_SERVICE"],
    [{ capacity: 5, opensAt: null, closesAt: null }, "NO_SERVICE"],
    [{ capacity: 0, opensAt: null, closesAt: null }, "NO_SERVICE"],
    [{ capacity: 0, opensAt: "09:00", closesAt: "18:00" }, "CLOSED"],
    [{ capacity: 1, opensAt: "09:00", closesAt: "18:00" }, "OPEN"],
  ])("of %j is %s", (day, status) => {
    expect(dayStatus(day)).toBe(status);
  });

  it("reads the same from the text of the form", () => {
    expect(
      formDayStatus({ capacity: "", opensAt: "09:00", closesAt: "18:00" }),
    ).toBe("NO_SERVICE");
    expect(
      formDayStatus({ capacity: "x", opensAt: "09:00", closesAt: "18:00" }),
    ).toBe("NO_SERVICE");
    expect(
      formDayStatus({ capacity: "0", opensAt: "09:00", closesAt: "18:00" }),
    ).toBe("CLOSED");
    expect(
      formDayStatus({ capacity: "3", opensAt: "09:00", closesAt: "" }),
    ).toBe("NO_SERVICE");
    expect(
      formDayStatus({ capacity: "3", opensAt: "09:00", closesAt: "18:00" }),
    ).toBe("OPEN");
  });
});

describe("formDayStatus with hours in the wrong order", () => {
  it("is without service", () => {
    expect(
      formDayStatus({ capacity: "3", opensAt: "18:00", closesAt: "09:00" }),
    ).toBe("NO_SERVICE");
  });
});

describe("takesOrders", () => {
  const hours = { opensAt: "09:00", closesAt: "18:00" };

  it("is false for a store without configuration", () => {
    expect(takesOrders(week(), [])).toBe(false);
  });

  it("is true with one open day", () => {
    expect(
      takesOrders(
        week((d) => (d === 2 ? { capacity: 1, ...hours } : {})),
        [],
      ),
    ).toBe(true);
  });

  it("opens a closed day only with an exception on a day with service", () => {
    // 2026-12-15 is a Tuesday.
    const tuesdayClosed = week((d) =>
      d === 2 ? { capacity: 0, ...hours } : {},
    );
    expect(
      takesOrders(tuesdayClosed, [{ date: "2026-12-15", capacity: 3 }]),
    ).toBe(true);
    expect(
      takesOrders(tuesdayClosed, [{ date: "2026-12-15", capacity: 0 }]),
    ).toBe(false);
    expect(
      takesOrders(tuesdayClosed, [{ date: "2026-12-16", capacity: 3 }]),
    ).toBe(false);
  });
});

describe("formatBusinessDate", () => {
  it.each([
    ["2026-12-15", "Terça, 15/12/2026"],
    ["2027-01-03", "Domingo, 03/01/2027"],
    ["2028-02-29", "Terça, 29/02/2028"],
  ])("formats %s", (date, text) => {
    expect(formatBusinessDate(date)).toBe(text);
  });
});
