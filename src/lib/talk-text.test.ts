import { describe, expect, it } from "vitest";
import { businessInstant } from "./business-date";
import {
  agoText,
  appointmentTime,
  deedText,
  initials,
  isSolvedToday,
  momentText,
} from "./talk-text";

const NOW = businessInstant("2026-12-24", "10:14");
const MINUTE = 60_000;

it.each([
  ["Renata Costa", "RC"],
  ["Ana Maria de Souza", "AS"],
  ["Érica", "É"],
  ["Cliente da demo 1", "CD"],
  ["123", ""],
])("the initials of %s are %s", (name, expected) => {
  expect(initials(name)).toBe(expected);
});

it.each([
  [-5, "agora"],
  [0.9, "agora"],
  [4, "há 4 min"],
  [59.9, "há 59 min"],
  [60, "há 1 h"],
  [23 * 60, "há 23 h"],
  [24 * 60, "há 1 dia"],
  [72 * 60, "há 3 dias"],
])("%d minutes ago is %s", (minutes, expected) => {
  expect(agoText(minutes * MINUTE)).toBe(expected);
});

it("shows the time of today and the date of another day", () => {
  const at = (date: string, time: string) =>
    momentText(businessInstant(date, time).toISOString(), NOW);
  expect(at("2026-12-24", "09:15")).toBe("09:15");
  expect(at("2026-12-23", "23:59")).toBe("qua, 23/12");
});

it("says when the appointment is", () => {
  const time = "10:30";
  expect(appointmentTime({ date: "2026-12-24", time }, NOW)).toBe(
    "hoje, 10:30",
  );
  expect(appointmentTime({ date: "2026-12-26", time }, NOW)).toBe(
    "sáb, 26/12, 10:30",
  );
});

it.each([
  [
    "Agendado: Laser, terça-feira, 29/12, às 15:00, com Juliana.",
    "Agendou Laser, terça-feira, 29/12, às 15:00",
  ],
  [
    "Confirmado: Laser, às 15:00, com Dra. Camila.",
    "Confirmou Laser, às 15:00",
  ],
  // Cut at the limit of the preview.
  ["Agendado: Laser, às 15:00", "Agendou Laser, às 15:00"],
  ["Abrimos às 09:00.", "Abrimos às 09:00."],
])("%s becomes %s", (body, expected) => {
  expect(deedText(body)).toBe(expected);
});

describe("isSolvedToday", () => {
  const solved = {
    state: "agent",
    lastMessage: { author: "agent", body: "Abrimos às 09:00." },
    lastMessageAt: businessInstant("2026-12-24", "09:15").toISOString(),
  };

  it("is an answer of the agent today", () => {
    expect(isSolvedToday(solved, NOW)).toBe(true);
  });

  it.each([
    ["with the reception", { state: "with_reception" }],
    ["without messages", { lastMessage: null }],
    [
      "waiting for the agent",
      { lastMessage: { author: "client", body: "Oi" } },
    ],
    [
      "waiting for the client",
      { lastMessage: { author: "agent", body: "Posso agendar? " } },
    ],
    [
      "of yesterday",
      { lastMessageAt: businessInstant("2026-12-23", "18:00").toISOString() },
    ],
  ])("is not a conversation %s", (_case, change) => {
    expect(isSolvedToday({ ...solved, ...change }, NOW)).toBe(false);
  });
});
