import { describe, expect, it } from "vitest";
import { dayOf, evaluateSlot, startTimes, type Schedule } from "./availability";

// 2026-12-14 is a Monday.
const MONDAY = "2026-12-14";
const TUESDAY = "2026-12-15";
const now = { date: MONDAY, time: "10:00" };
const hours = { opensAt: "09:00", closesAt: "18:00" };
const closed = { opensAt: null, closesAt: null };

const schedule: Schedule = new Map(
  [0, 1, 2, 3, 4, 5, 6].map((weekday) => [weekday, hours]),
);
const withTuesday = (day: typeof hours | typeof closed): Schedule =>
  new Map([...schedule, [2, day]]);

describe("evaluateSlot", () => {
  it("accepts a date with hours", () => {
    expect(evaluateSlot(schedule, now, TUESDAY)).toEqual({ ok: true });
    expect(evaluateSlot(schedule, now, TUESDAY, "09:00")).toEqual({ ok: true });
  });

  it("closes a day without hours, saved or not", () => {
    const missing = new Map(schedule);
    missing.delete(2);

    for (const rules of [withTuesday(closed), missing]) {
      expect(evaluateSlot(rules, now, TUESDAY, "10:00")).toEqual({
        ok: false,
        reason: "CLOSED",
      });
    }
  });

  it("refuses a past date", () => {
    expect(evaluateSlot(schedule, now, "2026-12-13")).toEqual({
      ok: false,
      reason: "PAST",
    });
  });

  it.each([
    ["09:00", false],
    ["09:01", true],
    ["18:00", true],
    ["18:01", false],
  ])("on another day, at %s: %s", (time, ok) => {
    const rules = withTuesday({ opensAt: "09:01", closesAt: "18:00" });

    expect(evaluateSlot(rules, now, TUESDAY, time)).toEqual(
      ok
        ? { ok }
        : {
            ok,
            reason: "OUTSIDE_HOURS",
            hours: { from: "09:01", to: "18:00" },
          },
    );
  });

  it.each([
    ["09:00", false],
    ["10:00", false],
    ["10:01", true],
    ["18:00", true],
  ])("on the same day at 10:00, at %s: %s", (time, ok) => {
    expect(evaluateSlot(schedule, now, MONDAY, time)).toEqual(
      ok ? { ok } : { ok, reason: "PAST" },
    );
  });

  it("offers today without a time only while a later time is left", () => {
    expect(evaluateSlot(schedule, { ...now, time: "17:59" }, MONDAY)).toEqual({
      ok: true,
    });
    expect(evaluateSlot(schedule, { ...now, time: "18:00" }, MONDAY)).toEqual({
      ok: false,
      reason: "PAST",
    });
  });

  it("turns at midnight", () => {
    const midnight = { date: "2026-12-01", time: "00:00" };

    expect(evaluateSlot(schedule, midnight, "2026-12-01", "09:00")).toEqual({
      ok: true,
    });
    expect(evaluateSlot(schedule, midnight, "2026-11-30", "23:00")).toEqual({
      ok: false,
      reason: "PAST",
    });
  });
});

describe("dayOf", () => {
  it("gives the hours of the weekday, or null when it is closed", () => {
    expect(dayOf(schedule, TUESDAY)).toEqual({ from: "09:00", to: "18:00" });
    expect(dayOf(withTuesday(closed), TUESDAY)).toBeNull();
  });

  it("is closed on a national holiday, even with hours", () => {
    // A Friday.
    expect(dayOf(schedule, "2026-12-25")).toBeNull();
    expect(evaluateSlot(schedule, now, "2026-12-25", "10:00")).toEqual({
      ok: false,
      reason: "CLOSED",
    });
  });
});

describe("startTimes", () => {
  it.each([
    ["ends at the closing", "17:00", "19:00", 60, 30, "17:00 17:30 18:00"],
    ["the step is longer", "09:00", "11:00", 30, 60, "09:00 10:00"],
    ["the opening is not on the hour", "09:15", "10:15", 30, 30, "09:15 09:45"],
    ["it takes the whole day", "09:00", "10:00", 60, 30, "09:00"],
    ["it does not fit", "09:00", "10:00", 70, 30, ""],
  ])("when %s", (_case, from, to, duration, step, expected) => {
    expect(startTimes({ from, to }, duration, step).join(" ")).toBe(expected);
  });
});
