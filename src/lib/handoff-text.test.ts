import { expect, it } from "vitest";
import { handoffText, handoffTitle } from "./handoff-text";
import { getTerms } from "./terms";

const { t } = getTerms("estetica");

it.each([
  ["health", "Dúvida de saúde", "Ele não dá orientação de saúde."],
  ["reschedule", "Quer remarcar", "Ele não remarca horários."],
  ["cancel", "Quer cancelar", "Ele não cancela horários."],
  ["human", "Precisa de você", "Pediram para falar com uma pessoa."],
  ["unknown", "Precisa de você", "Ele não tem essa informação."],
  [null, "Precisa de você", "Ele não tem essa informação."],
] as const)("%s", (reason, title, why) => {
  expect(handoffTitle(reason, t)).toBe(title);
  expect(handoffText(reason, t)).toBe(
    `${why} Ao assumir, ele para de responder a esta cliente até você devolver.`,
  );
});

it("uses the word of the segment", () => {
  expect(handoffText("health", getTerms("odonto").t)).toContain(
    "responder a este paciente até",
  );
});
