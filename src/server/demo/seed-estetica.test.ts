import { describe, expect, it } from "vitest";
import { addDays, businessInstant, businessNow } from "@/lib/business-date";
import { isHoliday } from "@/lib/holidays";
import { dayOf, startTimes } from "@/server/schedule/availability";
import {
  buildDemo,
  CLIENTS,
  CLINIC,
  PACKAGES,
  PROCEDURES,
  PROFESSIONALS,
  WEEK,
} from "./seed-estetica";

const schedule = new Map(WEEK.entries());
const at = (date: string, time: string) => businessInstant(date, time);

/** The appointments by day, as `HH:MM client status`. */
function agenda(now: Date) {
  const days: Record<string, string[]> = {};
  for (const { startsAt, client, status } of buildDemo(now).appointments) {
    const { date, time } = businessNow(startsAt);
    (days[date] ??= []).push(`${time} ${client} ${status}`);
  }
  return days;
}

const count = (rows: string[] = [], status: string) =>
  rows.filter((row) => row.endsWith(status)).length;

describe("buildDemo", () => {
  it("fills a normal day with the three statuses", () => {
    const days = agenda(at("2026-12-24", "10:12"));

    expect(days["2026-12-24"]?.sort()).toEqual([
      "09:00 Beatriz Lima missed",
      "10:30 Renata Costa pending",
      "11:00 Mariana Souza confirmed",
      "14:00 Patrícia Gomes confirmed",
      "15:00 Larissa Melo confirmed",
      "15:30 Paula Ribeiro pending",
      "16:30 Carla Nunes confirmed",
      "17:00 Fernanda Alves confirmed",
    ]);
    // Without Christmas and Sunday.
    expect(Object.keys(days).sort()).toEqual([
      "2026-12-24",
      "2026-12-26",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
    ]);
  });

  it("has one booking of the agent, from before the reset", () => {
    const now = at("2026-12-24", "10:12");
    const [booking, ...others] = buildDemo(now).appointments.filter(
      ({ source }) => source === "agent",
    );

    expect(others).toEqual([]);
    expect(booking?.client).toBe("Larissa Melo");
    // Otherwise the agenda shows it as just booked.
    expect(booking!.createdAt!.getTime()).toBeLessThan(now.getTime() - 60_000);
  });

  it.each([
    ["at night", "2026-12-22", "22:30"],
    ["right at the opening", "2026-12-22", "09:00"],
    ["on a Saturday", "2026-12-26", "10:00"],
  ])("has 8 today, one of them missed, %s", (_case, date, time) => {
    const today = agenda(at(date, time))[date];

    expect(today).toHaveLength(8);
    expect(count(today, "missed")).toBe(1);
    expect(count(today, "pending")).toBe(2);
    expect(count(today, "confirmed")).toBe(5);
  });

  it.each([
    ["before the opening", "2026-12-22", "08:59", "2026-12-22", "2026-12-21"],
    ["on a Sunday", "2026-12-20", "11:00", "2026-12-21", "2026-12-19"],
    ["on a holiday", "2026-12-25", "11:00", "2026-12-26", "2026-12-24"],
  ])("moves the examples %s", (_case, date, time, exampleDay, missedDay) => {
    const days = agenda(at(date, time));

    expect(days[exampleDay]).toHaveLength(7);
    expect(count(days[exampleDay], "missed")).toBe(0);
    expect(days[missedDay]).toEqual(["09:00 Beatriz Lima missed"]);
    expect(days[date === exampleDay ? "" : date]).toBeUndefined();
  });

  it("names the day in the talks when it is not today", () => {
    const text = (now: Date) =>
      buildDemo(now)
        .conversations.flatMap(({ messages }) => messages)
        .map(({ body }) => body)
        .join("\n");

    expect(text(at("2026-12-22", "10:00"))).toContain("Laser hoje, às 15:00");
    const sunday = text(at("2026-12-20", "10:00"));
    expect(sunday).toContain("Laser dia 21/12, às 15:00");
    expect(sunday).not.toContain("hoje");
  });

  it("has the three kinds of conversation", () => {
    const { conversations } = buildDemo(at("2026-12-22", "10:00"));

    expect(
      conversations.map(({ state, handoffReason }) => [state, handoffReason]),
    ).toEqual([
      ["needs_reception", "health"],
      ["needs_reception", "reschedule"],
      ["agent", null],
    ]);
  });

  // The appointments never pass through `book`, so the same rules are checked
  // here, in every kind of day and time.
  it("follows the rules of the schedule at any moment", () => {
    const problems: string[] = [];
    for (let day = 0; day < 120; day++) {
      const date = addDays("2026-10-01", day);
      for (const time of ["00:01", "08:59", "09:00", "12:15", "23:59"]) {
        const now = at(date, time);
        const { appointments, conversations } = buildDemo(now);
        const check = (ok: boolean, problem: string) => {
          if (!ok) problems.push(`${date} ${time}: ${problem}`);
        };

        for (const item of appointments) {
          const start = businessNow(item.startsAt);
          const hours = dayOf(schedule, start.date);
          const offer = PROCEDURES.find(({ name }) => name === item.procedure)!;
          check(
            hours !== null &&
              startTimes(hours, offer.durationMin, 30).includes(start.time),
            `${item.client} is outside the hours`,
          );
          check(!isHoliday(start.date), `${item.client} is on a holiday`);
          check(
            offer.professionals.includes(item.professional),
            `${item.client} has the wrong professional`,
          );
          check(
            item.status !== "missed" || item.startsAt <= now,
            `${item.client} missed the future`,
          );
          check(
            !item.reminderSentAt || item.reminderSentAt <= now,
            `${item.client} was reminded in the future`,
          );
          check(
            !appointments.some(
              (other) =>
                other !== item &&
                other.professional === item.professional &&
                other.startsAt < item.endsAt &&
                other.endsAt > item.startsAt,
            ),
            `${item.client} overlaps`,
          );
        }
        check(
          appointments.filter(({ packageLabel }) => packageLabel).length === 2,
          "wrong number of packages",
        );
        for (const { client, messages } of conversations) {
          const times = messages.map(({ createdAt }) => createdAt.getTime());
          check(
            times.every((t, i) => t < (times[i + 1] ?? now.getTime())),
            `the talk of ${client} is out of order or in the future`,
          );
        }
        const laser = appointments.find(
          ({ procedure }) => procedure === "Laser",
        )!;
        check(
          conversations.at(-1)!.messages.at(-1)!.createdAt < laser.startsAt,
          "the laser was booked after it started",
        );
      }
    }

    expect(problems).toEqual([]);
  });
});

describe("the example clinic", () => {
  it("has the size that the demo needs", () => {
    expect(PROFESSIONALS).toHaveLength(2);
    expect(PROCEDURES).toHaveLength(8);
    expect(PACKAGES).toHaveLength(3);
    expect(CLIENTS).toHaveLength(10);
  });

  it("uses only phones reserved for examples", () => {
    const phones = [CLINIC, ...CLIENTS].map(({ phone }) => phone);

    expect(new Set(phones).size).toBe(phones.length);
    for (const phone of phones) expect(phone).toMatch(/^\(11\) 90000-00\d\d$/);
  });
});
