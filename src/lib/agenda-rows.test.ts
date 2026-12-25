import { describe, expect, it } from "vitest";
import { findNext, shortestOffers, withFreeTimes } from "./agenda-rows";

describe("findNext", () => {
  const at = (hour: number, status: string) => ({
    startsAt: `2026-12-24T${hour}:00:00.000Z`,
    status,
  });
  const now = new Date("2026-12-24T13:00:00.000Z");

  it("skips what is over, missed or cancelled", () => {
    const next = at(16, "pending");
    const items = [
      at(12, "confirmed"),
      at(13, "confirmed"),
      at(14, "cancelled"),
      at(15, "missed"),
      next,
      at(17, "confirmed"),
    ];
    expect(findNext(items, now)).toBe(next);
  });

  it("finds nothing after the last one", () => {
    expect(findNext([at(12, "confirmed")], now)).toBeUndefined();
  });
});

describe("withFreeTimes", () => {
  const item = (time: string, status = "confirmed") => ({ time, status });
  const show = (items: ReturnType<typeof item>[], free: string[]) =>
    withFreeTimes(items, free).map(({ type, time }) =>
      type === "free" ? `+${time}` : time,
    );

  it("shows one free time in each gap, the first", () => {
    expect(
      show(
        [item("10:00"), item("14:00")],
        ["15:30", "11:00", "09:00", "09:30", "11:30", "15:00"],
      ),
    ).toEqual(["+09:00", "10:00", "+11:00", "14:00", "+15:00"]);
  });

  it("shows no free time when there is none", () => {
    expect(show([item("10:00"), item("11:00")], [])).toEqual([
      "10:00",
      "11:00",
    ]);
  });

  it("offers the time of a cancelled one, and does not split the gap", () => {
    expect(
      show([item("10:00", "cancelled"), item("12:00")], ["10:00", "10:30"]),
    ).toEqual(["10:00", "+10:00", "12:00"]);
  });

  it("does not offer a time that already has an appointment", () => {
    // Another professional is free at the same time.
    expect(show([item("10:00")], ["10:00"])).toEqual(["10:00"]);
  });

  it("keeps two appointments at the same time", () => {
    expect(show([item("10:00"), item("10:00")], ["11:00"])).toEqual([
      "10:00",
      "10:00",
      "+11:00",
    ]);
  });
});

describe("shortestOffers", () => {
  it("asks once for each professional, with the shortest procedure", () => {
    expect(
      shortestOffers([
        { id: "long", durationMin: 90, professionalIds: ["a", "b"] },
        { id: "short", durationMin: 30, professionalIds: ["a"] },
        { id: "nobody", durationMin: 15, professionalIds: [] },
      ]),
    ).toEqual([
      { procedureId: "short", professionalId: "a" },
      { procedureId: "long", professionalId: "b" },
    ]);
  });
});
