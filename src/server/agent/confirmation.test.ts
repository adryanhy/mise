import { describe, expect, it } from "vitest";
import { wasOffered } from "./confirmation";

const choice = {
  procedure: "Peeling químico",
  professional: "Juliana",
  otherProfessionals: ["Dra. Camila"],
  date: "2026-12-29",
  time: "14:00",
};
const OFFER =
  "Posso agendar Peeling químico, terça-feira, 29/12, às 14:00, com Juliana?";

describe("wasOffered", () => {
  it.each([
    [OFFER, "sim"],
    [OFFER, "👍"],
    ["Tenho PEELING QUIMICO dia 29/12, 14h, com a juliana. Pode ser?", "ok"],
    ["Peeling químico com Juliana, 29/12 às 14h00?", "Pode"],
  ])("accepts %j, answered with %j", (offer, answer) => {
    expect(wasOffered({ offer, answer }, choice)).toBe(true);
  });

  it.each([
    ["no offer", null, "sim"],
    ["another time", OFFER.replace("14:00", "15:00"), "sim"],
    ["two times", OFFER.replace("14:00", "14:00 ou 15:00"), "sim"],
    ["no time", OFFER.replace("às 14:00", ""), "sim"],
    ["another date", OFFER.replace("29/12", "30/12"), "sim"],
    ["no date", OFFER.replace("29/12", "amanhã"), "sim"],
    ["another procedure", OFFER.replace("Peeling químico", "Laser"), "sim"],
    ["another professional", OFFER.replace("Juliana", "Dra. Camila"), "sim"],
    ["two professionals", `${OFFER} Ou com Dra. Camila?`, "sim"],
    ["a refusal", OFFER, "Não, obrigada"],
  ])("refuses %s", (_, offer, answer) => {
    expect(wasOffered({ offer, answer }, choice)).toBe(false);
  });
});
