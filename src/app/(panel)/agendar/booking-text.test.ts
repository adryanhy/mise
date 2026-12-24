import { describe, expect, it } from "vitest";
import { bookingError, missingText } from "./booking-text";

const terms = {
  theClient: "a cliente",
  procedure: "procedimento",
  professional: "profissional",
};
const complete = {
  client: {
    type: "new" as const,
    name: "Cliente Exemplo",
    phone: "(11) 90000-0001",
  },
  hasProcedure: true,
  hasProfessional: true,
  hasTime: true,
};

describe("missingText", () => {
  it("says nothing when all is there", () => {
    expect(missingText(complete, terms)).toBeNull();
  });

  it.each([
    [{ client: { type: "search" as const, found: null } }, "Escolha a cliente"],
    [{ client: { ...complete.client, name: " " } }, "Escreva o nome"],
    [
      { client: { ...complete.client, phone: "90000" } },
      "Escreva o telefone com DDD",
    ],
    [{ hasProcedure: false }, "Escolha o procedimento"],
    [{ hasProfessional: false }, "Escolha o profissional"],
    [{ hasTime: false }, "Escolha um horário"],
  ])("with %j asks: %s", (change, text) => {
    expect(missingText({ ...complete, ...change }, terms)).toBe(text);
  });

  it("asks for the first thing of the screen", () => {
    const empty = { ...complete, hasProcedure: false, hasTime: false };
    expect(missingText(empty, terms)).toBe("Escolha o procedimento");
  });
});

describe("bookingError", () => {
  it("asks for another time when somebody took it", () => {
    expect(bookingError("SLOT_TAKEN")).toEqual({
      text: "Esse horário acabou de ser ocupado. Escolha outro.",
      isTime: true,
    });
  });

  it.each(["PAST", "CLOSED", "OUTSIDE_HOURS", "NOT_QUALIFIED"])(
    "%s reads the times again",
    (error) => {
      expect(bookingError(error).isTime).toBe(true);
    },
  );

  it.each(["NOT_FOUND", "INVALID", undefined])("%s keeps the time", (error) => {
    expect(bookingError(error).isTime).toBe(false);
  });
});
