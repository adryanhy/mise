import { describe, expect, it } from "vitest";
import { checkNames } from "./names";

const catalog = {
  professionals: [{ name: "Juliana" }, { name: "Dra. Camila" }],
  procedures: [{ name: "Laser" }, { name: "Limpeza de pele" }],
};
const check = (text: string, known: string[] = []) =>
  checkNames(text, catalog, known);

describe("checkNames", () => {
  it.each([
    "Posso agendar Laser, terça-feira, 29/12, às 10:00, com Juliana?",
    "Posso agendar Limpeza de pele, terça-feira, 29/12, às 10:00, com a Dra. Camila?",
    "Posso agendar para terça-feira, 29/12, às 14:30, com a Juliana?",
    "Posso agendar com qual profissional, Juliana ou Dra. Camila?",
    "Tenho 10:00 com a Juliana e 11:00 com a Camila. Qual prefere?",
    "A Juliana atende na Rua Exemplo, 123. Quer agendar?",
    "Seu laser ficou para sábado, com a Juliana. Até lá!",
    "Pode falar com a recepção.",
    "Vou falar com a Equipe para você.",
    "Um momento, com a Recepção.",
    "Atendemos às 10:00. Você pode tirar isso com a Clínica.",
    "Às 10:00, com a Doutora Camila.",
    "Olá! 😊",
  ])("keeps %j", (text) => {
    expect(check(text)).toBe(text);
  });

  it.each([
    ["com Juliana Silva?", "com Juliana?"],
    ["com a Juliana da Silva Souza.", "com a Juliana."],
    ["com a Dra. Camila Souza às 10:00", "com a Dra. Camila às 10:00"],
    ["A Camila Souza atende.", "A Camila atende."],
  ])("takes the invented surname from %j", (text, expected) => {
    expect(check(text)).toBe(expected);
  });

  it("keeps the longest name of the catalog", () => {
    const professionals = [{ name: "Juliana" }, { name: "Juliana Silva" }];
    const text = "Pode ser com a Juliana Silva ou com a Juliana?";
    expect(checkNames(text, { ...catalog, professionals }, [])).toBe(text);
  });

  it.each([
    "Tenho 10:00 com a Fernanda.",
    "A Dra. Paula atende às 10:00.",
    "Com a Fernanda tem às 14h.",
    "Tenho 10:00 com a Juliana ou com a Paula.",
    "Às 10:00, com a Doutora Paula.",
    "Fale com o Dr. Marcos.",
    "Posso agendar Laser, terça-feira, 29/12, às 10:00, com Fernanda?",
    "Posso agendar Bronzeamento, terça-feira, 29/12, às 10:00, com Juliana?",
  ])("refuses %j", (text) => {
    expect(check(text)).toBeNull();
  });

  it("lets the agent repeat a name that the client wrote", () => {
    const text = "A Dra. Paula não atende aqui.";
    expect(check(text, ["Quero a dra. paula"])).toBe(text);
  });
});
