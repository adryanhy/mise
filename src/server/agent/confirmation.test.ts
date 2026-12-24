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
    [OFFER, "Sim, pode marcar no dia 29 com a Juliana, obrigada!"],
    [OFFER, "pode ser\nconfirmo 😊"],
    [OFFER, "SIIIM!!! 👍🏽"],
    [OFFER, "ss, blz, valeu :)"],
    [OFFER, "Sim, terça, 29/12, às 14h, com a Juliana"],
    [OFFER, "ok, dia 29 às 14"],
    [OFFER, "Tá bom, obrigada ❤️"],
    [OFFER, "Boa tarde! Pode ser nesse dia, por mim tudo bem. Até lá"],
    [OFFER, "Quero o peeling químico sim, por favor"],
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
  ])("refuses %s", (_, offer, answer) => {
    expect(wasOffered({ offer, answer }, choice)).toBe(false);
  });

  it.each([
    "Não, obrigada",
    "nao, espera",
    "espera, não",
    "Sim, mas não",
    "tanto faz, não",
    "❌ não",
    "sim\nnão",
    "sim... NÃÃÃO",
    "sim, na\u0303o",
    "ñ",
    "agora n quero",
    "sim, espera",
    "ok, cancela",
    "pode ser outro horário",
    "deixa pra lá",
    "👎",
    "❌",
    "Nenhum, obrigada",
    "Mudei de ideia",
    "Sim, mudei de ideia",
    "melhor semana que vem",
    "sim, mas tomo isotretinoína",
    "sim, às 15h",
    "sim, às 12",
    "pode ser à tarde",
    "pode ser de noite",
    "quero já",
    "ok, dia 30",
    "sim, 30/12",
    "sim, quarta-feira",
    "sim, com a Camila",
    "pode?",
    "sim ✗",
    "obrigada",
    "bom dia",
    "😊",
    "",
  ])("refuses the answer %j", (answer) => {
    expect(wasOffered({ offer: OFFER, answer }, choice)).toBe(false);
  });
});
