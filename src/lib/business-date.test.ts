import { describe, expect, it } from "vitest";
import {
  addDays,
  businessInstant,
  businessNow,
  fromDbDate,
  fromDbTime,
  isBusinessDate,
  isBusinessTime,
  toDbDate,
  toDbTime,
  weekdayOf,
} from "./business-date";

describe("businessNow", () => {
  // São Paulo is 3 hours behind UTC, without daylight saving time since 2019.
  it.each([
    ["2026-12-15T02:59:00Z", { date: "2026-12-14", time: "23:59" }],
    ["2026-12-15T02:59:59.999Z", { date: "2026-12-14", time: "23:59" }],
    ["2026-12-15T03:00:00Z", { date: "2026-12-15", time: "00:00" }],
    ["2027-01-01T02:59:00Z", { date: "2026-12-31", time: "23:59" }],
    ["2027-01-01T03:00:00Z", { date: "2027-01-01", time: "00:00" }],
    ["2028-03-01T02:30:00Z", { date: "2028-02-29", time: "23:30" }],
    ["2026-06-30T15:05:00Z", { date: "2026-06-30", time: "12:05" }],
  ])("reads %s in São Paulo", (instant, expected) => {
    expect(businessNow(new Date(instant))).toEqual(expected);
  });

  it("does not depend on the zone of the server", () => {
    const zone = process.env.TZ;
    const instant = new Date("2026-12-15T02:59:00Z");
    try {
      for (const tz of ["UTC", "Asia/Tokyo", "America/Los_Angeles"]) {
        process.env.TZ = tz;
        expect(businessNow(instant)).toEqual({
          date: "2026-12-14",
          time: "23:59",
        });
      }
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});

describe("addDays", () => {
  it.each([
    ["2026-12-14", 2, "2026-12-16"],
    ["2026-01-31", 1, "2026-02-01"],
    ["2026-12-31", 1, "2027-01-01"],
    ["2027-01-01", -1, "2026-12-31"],
    ["2028-02-28", 1, "2028-02-29"],
    ["2028-02-29", 1, "2028-03-01"],
    ["2027-02-28", 1, "2027-03-01"],
    ["2026-12-14", 0, "2026-12-14"],
    ["2026-12-14", 365, "2027-12-14"],
  ])("%s + %i = %s", (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });
});

describe("weekdayOf", () => {
  it.each([
    ["2026-12-13", 0],
    ["2026-12-14", 1],
    ["2026-12-16", 3],
    ["2026-12-19", 6],
    ["2028-02-29", 2],
  ])("%s is %i", (date, weekday) => {
    expect(weekdayOf(date)).toBe(weekday);
  });
});

describe("isBusinessDate", () => {
  it.each(["2026-12-14", "2028-02-29", "2026-01-01", "2026-12-31"])(
    "accepts %s",
    (date) => {
      expect(isBusinessDate(date)).toBe(true);
    },
  );

  it.each([
    "2027-02-29",
    "2026-13-01",
    "2026-00-10",
    "2026-04-31",
    "2026-12-1",
    "0099-01-01",
    "2026-12-14T00:00",
    " 2026-12-14",
    "",
  ])("refuses %j", (date) => {
    expect(isBusinessDate(date)).toBe(false);
  });
});

describe("isBusinessTime", () => {
  it.each(["00:00", "09:30", "23:59"])("accepts %s", (time) => {
    expect(isBusinessTime(time)).toBe(true);
  });

  it.each(["24:00", "9:30", "09:60", "09:30:00", "", "0930"])(
    "refuses %j",
    (time) => {
      expect(isBusinessTime(time)).toBe(false);
    },
  );
});

describe("database values", () => {
  it("keeps the date and the time as they were", () => {
    expect(fromDbDate(toDbDate("2028-02-29"))).toBe("2028-02-29");
    expect(toDbDate("2026-12-14").toISOString()).toBe(
      "2026-12-14T00:00:00.000Z",
    );
    expect(fromDbTime(toDbTime("23:59"))).toBe("23:59");
    expect(toDbTime("09:05").toISOString()).toBe("1970-01-01T09:05:00.000Z");
  });

  it("refuses invalid values", () => {
    expect(() => toDbDate("2027-02-29")).toThrow(RangeError);
    expect(() => toDbTime("24:00")).toThrow(RangeError);
  });
});

describe("businessInstant", () => {
  it.each([
    ["2026-12-14", "00:00", "2026-12-14T03:00:00.000Z"],
    ["2026-12-14", "23:59", "2026-12-15T02:59:00.000Z"],
    // Daylight saving time, which ended in 2019.
    ["2018-12-14", "10:00", "2018-12-14T12:00:00.000Z"],
  ])("finds %s %s in São Paulo", (date, time, expected) => {
    expect(businessInstant(date, time).toISOString()).toBe(expected);
  });

  it("refuses invalid values", () => {
    expect(() => businessInstant("2027-02-29", "10:00")).toThrow(RangeError);
    expect(() => businessInstant("2026-12-14", "24:00")).toThrow(RangeError);
  });
});
