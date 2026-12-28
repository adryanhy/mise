import { expect, it } from "vitest";
import { businessInstant } from "@/lib/business-date";
import { buildSystemPrompt } from "./prompt";

const catalog = {
  procedures: [
    {
      id: "p1",
      name: "Laser",
      durationMin: 30,
      priceCents: 12_000,
      professionalIds: ["w1"],
    },
    {
      id: "p2",
      name: "Drenagem",
      durationMin: 50,
      priceCents: 15_000,
      professionalIds: [],
    },
  ],
  professionals: [{ id: "w1", name: "Juliana", roleLabel: "Esteticista" }],
};
const NOW = businessInstant("2026-12-22", "22:30");
const promptFor = (segment: string) =>
  buildSystemPrompt({ name: "Exemplo", segment }, catalog, NOW);

it("has the date of São Paulo, the next days and the ids", () => {
  const prompt = promptFor("estetica");
  expect(prompt).toContain("Agora: terça-feira, 22/12, 22:30.");
  expect(prompt).toContain("quarta-feira, 23/12 = 2026-12-23");
  expect(prompt).toContain("Laser = p1 (Juliana = w1)");
  expect(prompt).toContain("Drenagem = p2 (ninguém no momento)");
});

it("leaves the prices to the tools", () => {
  expect(promptFor("estetica")).not.toMatch(/120,00|150,00/);
});

it("has the appointment that waits for an answer, only when there is one", () => {
  const summary = "Laser, terça-feira, 29/12, às 10:00, com Juliana";
  const store = { name: "Exemplo", segment: "estetica" };
  const prompt = buildSystemPrompt(store, catalog, NOW, { summary });
  expect(prompt).toContain(`aguardando a resposta da pessoa: ${summary}.`);
  expect(prompt).toContain(`"Posso confirmar ${summary}?"`);
  expect(promptFor("estetica")).not.toContain("responder_confirmacao");
});

it("tells about packages, but does not sell or count them", () => {
  expect(promptFor("estetica")).toContain(
    "Você não vende pacote nem controla quantas sessões já foram usadas",
  );
});

it("uses the words of the segment", () => {
  expect(promptFor("vet")).toContain("tutores");
  expect(promptFor("odonto")).toContain("pacientes");
});
