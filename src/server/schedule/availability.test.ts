import { describe, expect, it } from "vitest";
import { dayOf, evaluateSlot, type Schedule } from "./availability";

// 2026-12-14 is a Monday.
const MONDAY = "2026-12-14";
const now = { date: MONDAY, time: "10:00" };
const hours = { opensAt: "09:00", closesAt: "18:00" };
const order = { leadDays: 0, need: 1 };

function schedule(change: Partial<Schedule> = {}): Schedule {
  return {
    weekdays: new Map(
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => [
        weekday,
        { capacity: 10, ...hours },
      ]),
    ),
    exceptions: new Map(),
    used: new Map(),
    ...change,
  };
}

const withDay = (
  weekday: number,
  day: {
    capacity: number | null;
    opensAt: string | null;
    closesAt: string | null;
  },
) => {
  const weekdays = new Map(schedule().weekdays);
  weekdays.set(weekday, day);
  return schedule({ weekdays });
};

describe("evaluateSlot", () => {
  it("accepts a free date and tells the free places", () => {
    expect(evaluateSlot(schedule(), order, now, "2026-12-15", "09:00")).toEqual(
      { ok: true, remaining: 10 },
    );
  });

  it("refuses with weight 3 and quantity 2 when 5 places are free", () => {
    const used = new Map([["2026-12-15", 5]]);

    expect(
      evaluateSlot(
        schedule({ used }),
        { leadDays: 0, need: 6 },
        now,
        "2026-12-15",
      ),
    ).toEqual({ ok: false, reason: "FULL" });
    expect(
      evaluateSlot(
        schedule({ used }),
        { leadDays: 0, need: 5 },
        now,
        "2026-12-15",
      ),
    ).toEqual({ ok: true, remaining: 5 });
  });

  it("never returns negative places when the use is above the limit", () => {
    const used = new Map([["2026-12-15", 15]]);

    expect(evaluateSlot(schedule({ used }), order, now, "2026-12-15")).toEqual({
      ok: false,
      reason: "FULL",
    });
    expect(
      evaluateSlot(
        schedule({ used }),
        { leadDays: 0, need: 0 },
        now,
        "2026-12-15",
      ),
    ).toEqual({ ok: true, remaining: 0 });
  });

  it("uses the exception only on its date", () => {
    const exceptions = new Map([["2026-12-15", 2]]);
    const used = new Map([
      ["2026-12-15", 2],
      ["2026-12-22", 2],
    ]);
    const rules = schedule({ exceptions, used });

    expect(evaluateSlot(rules, order, now, "2026-12-15")).toEqual({
      ok: false,
      reason: "FULL",
    });
    expect(evaluateSlot(rules, order, now, "2026-12-22")).toEqual({
      ok: true,
      remaining: 8,
    });
  });

  it("closes the day with an exception of zero", () => {
    const exceptions = new Map([["2026-12-15", 0]]);

    expect(
      evaluateSlot(schedule({ exceptions }), order, now, "2026-12-15"),
    ).toEqual({ ok: false, reason: "CLOSED" });
  });

  it.each([
    ["without capacity", { capacity: null, ...hours }],
    ["without hours", { capacity: 10, opensAt: null, closesAt: null }],
  ])("never offers a day %s, even with an exception", (_what, day) => {
    const rules = withDay(2, day);
    const exceptions = new Map([["2026-12-15", 5]]);

    expect(evaluateSlot(rules, order, now, "2026-12-15")).toEqual({
      ok: false,
      reason: "CLOSED",
    });
    expect(
      evaluateSlot({ ...rules, exceptions }, order, now, "2026-12-15"),
    ).toEqual({ ok: false, reason: "CLOSED" });
  });

  // The exception replaces the limit of the weekday, also a limit of zero.
  it("closes a weekday with limit zero, and opens it with an exception", () => {
    const rules = withDay(2, { capacity: 0, ...hours });
    const exceptions = new Map([["2026-12-15", 5]]);

    expect(evaluateSlot(rules, order, now, "2026-12-15")).toEqual({
      ok: false,
      reason: "CLOSED",
    });
    expect(
      evaluateSlot({ ...rules, exceptions }, order, now, "2026-12-15"),
    ).toEqual({ ok: true, remaining: 5 });
  });

  it("treats a day without a saved row as closed", () => {
    const weekdays = new Map(schedule().weekdays);
    weekdays.delete(2);

    expect(
      evaluateSlot(
        schedule({ weekdays, exceptions: new Map([["2026-12-15", 5]]) }),
        order,
        now,
        "2026-12-15",
      ),
    ).toEqual({ ok: false, reason: "CLOSED" });
  });

  it("offers Wednesday first with lead time 2 on a Monday", () => {
    const lead = { leadDays: 2, need: 1 };

    expect(evaluateSlot(schedule(), lead, now, "2026-12-15")).toEqual({
      ok: false,
      reason: "LEAD_TIME",
    });
    expect(evaluateSlot(schedule(), lead, now, "2026-12-16")).toMatchObject({
      ok: true,
    });
  });

  it("refuses a past date", () => {
    expect(evaluateSlot(schedule(), order, now, "2026-12-13")).toEqual({
      ok: false,
      reason: "PAST",
    });
  });

  it.each([
    ["09:00", "OUTSIDE_HOURS"],
    ["17:59", true],
    ["18:00", true],
    ["18:01", "OUTSIDE_HOURS"],
    ["08:59", "OUTSIDE_HOURS"],
  ])("on another day, at %s: %s", (time, expected) => {
    const result = evaluateSlot(
      withDay(2, { capacity: 10, opensAt: "09:01", closesAt: "18:00" }),
      order,
      now,
      "2026-12-15",
      time,
    );

    if (expected === true) expect(result).toMatchObject({ ok: true });
    else {
      expect(result).toEqual({
        ok: false,
        reason: expected,
        hours: { from: "09:01", to: "18:00" },
      });
    }
  });

  it.each([
    ["09:00", "PAST"],
    ["10:00", "PAST"],
    ["10:01", true],
    ["18:00", true],
  ])("on the same day at 10:00, at %s: %s", (time, expected) => {
    const result = evaluateSlot(schedule(), order, now, MONDAY, time);

    if (expected === true) expect(result).toMatchObject({ ok: true });
    else expect(result).toEqual({ ok: false, reason: expected });
  });

  it("offers today without a time only while a later time is left", () => {
    expect(
      evaluateSlot(schedule(), order, { ...now, time: "17:59" }, MONDAY),
    ).toMatchObject({ ok: true });
    expect(
      evaluateSlot(schedule(), order, { ...now, time: "18:00" }, MONDAY),
    ).toEqual({ ok: false, reason: "PAST" });
  });

  it("turns at midnight: 23:59 is still the same day", () => {
    const late = { date: "2026-12-31", time: "23:59" };
    const midnight = { date: "2027-01-01", time: "00:00" };
    const lead = { leadDays: 1, need: 1 };

    // With lead time 1, the first date is the day after "today".
    expect(evaluateSlot(schedule(), lead, late, "2026-12-31")).toEqual({
      ok: false,
      reason: "LEAD_TIME",
    });
    expect(evaluateSlot(schedule(), lead, late, "2027-01-01")).toMatchObject({
      ok: true,
    });
    expect(evaluateSlot(schedule(), lead, midnight, "2027-01-01")).toEqual({
      ok: false,
      reason: "LEAD_TIME",
    });
    expect(
      evaluateSlot(schedule(), lead, midnight, "2027-01-02"),
    ).toMatchObject({ ok: true });
    // Without lead time, 00:00 already opens the new day.
    expect(
      evaluateSlot(schedule(), order, midnight, "2027-01-01", "09:00"),
    ).toMatchObject({ ok: true });
    expect(
      evaluateSlot(schedule(), order, midnight, "2026-12-31", "23:00"),
    ).toEqual({ ok: false, reason: "PAST" });
  });

  it("counts the lead time across February 29", () => {
    const lead = { leadDays: 2, need: 1 };
    const feb = { date: "2028-02-28", time: "10:00" };

    expect(evaluateSlot(schedule(), lead, feb, "2028-02-29")).toMatchObject({
      reason: "LEAD_TIME",
    });
    expect(evaluateSlot(schedule(), lead, feb, "2028-03-01")).toMatchObject({
      ok: true,
    });
  });
});

describe("dayOf", () => {
  it("keeps the hours of the weekday with an exception", () => {
    const exceptions = new Map([["2026-12-15", 3]]);

    expect(dayOf(schedule({ exceptions }), "2026-12-15")).toEqual({
      capacity: 3,
      from: "09:00",
      to: "18:00",
    });
  });
});
