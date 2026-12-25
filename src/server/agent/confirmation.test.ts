import { describe, expect, it } from "vitest";
import {
  asksToBook,
  bookingQuestion,
  claimsAnswer,
  claimsChange,
  isAtTime,
  offeredTime,
  wasAnswered,
  wasOffered,
} from "./confirmation";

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
    [OFFER, "Claro que sim!"],
    [OFFER, "Com certeza"],
    [OFFER, "Sim, dia 29/12 às 14h com a Juliana"],
    [OFFER, "vou sim, que bom"],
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
    "claro que não",
    "com certeza não",
    "vou pensar",
    "vou  confirmar",
    "vou\nconfirmar",
    "ok, que horário?",
    "sim, dia 30/12",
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

describe("claimsAnswer", () => {
  it.each([
    "Sua Drenagem está confirmada!",
    "Pronto, cancelei.",
    "Confirmamos seu horário",
    "Horário DESMARCADO",
  ])("finds %j", (text) => {
    expect(claimsAnswer(text)).toBe(true);
  });

  it.each([
    OFFER.replace("agendar", "confirmar"),
    "Só para confirmar: você vem?",
    "Quer cancelar?",
  ])("accepts %j", (text) => {
    expect(claimsAnswer(text)).toBe(false);
  });
});

describe("wasAnswered", () => {
  const CONFIRM = OFFER.replace("agendar", "confirmar");
  const CANCEL = OFFER.replace("agendar", "cancelar");
  const statusFor = (offer: string | null, answer: string) =>
    (["confirmed", "cancelled"] as const).filter((status) =>
      wasAnswered({ offer, answer }, choice, status),
    );

  it.each([
    "confirmo",
    "sim",
    "👍",
    "Confirmado, obrigada!",
    "vou sim",
    "Eu vou",
    "estarei lá",
    "pode confirmar",
    "Claro que sim, dia 29/12 às 14h",
  ])("confirms with %j", (answer) => {
    expect(statusFor(CONFIRM, answer)).toEqual(["confirmed"]);
  });

  it("takes the message sent right after a booking as the same question", () => {
    const booked =
      'Oi! Reservei seu horário: Peeling químico com Juliana, terça-feira, 29/12 às 14:00. Para confirmar, é só responder "sim".';
    expect(statusFor(booked, "sim")).toEqual(["confirmed"]);
    expect(statusFor(booked, "não vou poder ir")).toEqual(["cancelled"]);
    expect(statusFor(booked, "não sei")).toEqual([]);
    expect(statusFor(booked.replace("14:00", "15:00"), "sim")).toEqual([]);
    // It never asks for a new booking.
    expect(wasOffered({ offer: booked, answer: "sim" }, choice)).toBe(false);
  });

  it.each([
    "não vou",
    "não posso",
    "Nao vou poder ir",
    "infelizmente não consigo ir 😢",
    "não vai dar, desculpa",
    "não vou conseguir mais",
    "dia 29 não posso",
    "cancela por favor",
    "Quero cancelar",
  ])("cancels with %j", (answer) => {
    expect(statusFor(CONFIRM, answer)).toEqual(["cancelled"]);
    expect(statusFor(CANCEL, answer)).toEqual(["cancelled"]);
  });

  it.each([
    "não",
    "talvez",
    "não sei",
    "acho que não vou",
    "acho que sim",
    "não vou cancelar",
    "não cancela",
    "não quero cancelar",
    "não vou faltar",
    "não posso perder",
    "não vou me atrasar",
    "não vou com a Juliana",
    "sim, não vou",
    "sim, mas não posso às 14h",
    "não posso às 15h",
    "vou ver",
    "vou confirmar",
    "posso?",
    "não vou?",
    "qual o endereço?",
    "obrigada",
    "😢",
    "",
  ])("changes nothing with %j", (answer) => {
    expect(statusFor(CONFIRM, answer)).toEqual([]);
  });

  it.each(["sim", "pode", "pode cancelar, obrigada", "ok 👍", "isso"])(
    "cancels with %j after the question about it",
    (answer) => {
      expect(statusFor(CANCEL, answer)).toEqual(["cancelled"]);
    },
  );

  it.each(["não", "vou", "sim, vou", "quero ir", "confirmo", "não cancela"])(
    "does not cancel with %j after the question about it",
    (answer) => {
      expect(statusFor(CANCEL, answer)).toEqual([]);
    },
  );

  it.each([
    ["nothing", null],
    ["another time", CONFIRM.replace("14:00", "15:00")],
    ["another date", CONFIRM.replace("29/12", "30/12")],
    ["another procedure", CONFIRM.replace("Peeling químico", "Laser")],
    ["both", `${CONFIRM} ${CANCEL}`],
    ["a booking", OFFER],
    ["no question", CONFIRM.replace("Posso confirmar ", "Seu horário: ")],
  ])("refuses after a message about %s", (_, offer) => {
    expect(statusFor(offer, "sim")).toEqual([]);
    expect(statusFor(offer, "não vou")).toEqual([]);
  });

  it("does not book after a question about another action", () => {
    for (const offer of [CONFIRM, CANCEL]) {
      expect(wasOffered({ offer, answer: "sim" }, choice)).toBe(false);
    }
  });
});

describe("claimsChange", () => {
  it.each([
    "Agendado!",
    "Prontinho, seu horário está agendado para 29/12.",
    "Sua drenagem foi marcada.",
    "Agendei para você 😊",
    "Marquei às 14:00.",
    "RESERVADO",
    "Posso ajudar em algo mais? Seu horário está confirmado.",
    "Não se preocupe, já está agendado.",
    "Seu horário está garantido!",
    "Garanti sua vaga às 14:00.",
  ])("finds a booking in %j", (text) => {
    expect(claimsChange(text)).toBe("booked");
  });

  it.each([
    "Seu horário foi cancelado.",
    "Cancelei para você.",
    "Desmarcado!",
    "Remarquei para as 15:00.",
    "Cancelado. O novo está agendado.",
  ])("finds a cancellation in %j", (text) => {
    expect(claimsChange(text)).toBe("cancelled");
  });

  it.each([
    OFFER,
    "Olá! Como posso ajudar?",
    "Quer deixar agendado?",
    "Nada foi agendado ainda.",
    "Ainda não agendei. " + OFFER,
    "Você não tem nenhum horário marcado.",
    "Quando estiver agendado, você recebe um lembrete.",
    "Para agendar, preciso do dia e do horário.",
    "Atendemos com hora marcada.",
    "Ainda não está garantido.",
  ])("finds nothing in %j", (text) => {
    expect(claimsChange(text)).toBeNull();
  });
});

describe("the offer that the client accepted", () => {
  const TODAY = "2026-12-22";

  it("has one day and one time", () => {
    expect(offeredTime(OFFER, TODAY)).toEqual({
      date: "2026-12-29",
      time: "14:00",
    });
    // In January, of the next year.
    expect(offeredTime(OFFER.replace("29/12", "05/01"), TODAY)?.date).toBe(
      "2027-01-05",
    );
  });

  it.each([
    "Posso agendar Drenagem com Juliana?",
    OFFER.replace("às 14:00", ""),
    OFFER.replace("29/12, ", ""),
    OFFER.replace("14:00", "14:00 ou 15:00"),
    OFFER.replace("29/12", "29/12 ou 30/12"),
    OFFER.replace("29/12", "31/02"),
  ])("has no time in %j", (text) => {
    expect(offeredTime(text, TODAY)).toBeNull();
  });

  it("is about the same day and time", () => {
    expect(isAtTime("Dia 29/12, 14h", choice)).toBe(true);
    expect(isAtTime("Dia 30/12, 14h", choice)).toBe(false);
    expect(isAtTime("Às 14h", choice)).toBe(false);
  });

  it("is only the question of the booking", () => {
    expect(bookingQuestion(`Tenho sim! ${OFFER} Fico no aguardo.`)).toBe(OFFER);
    expect(bookingQuestion("Posso ajudar?")).toBeNull();
    expect(asksToBook(OFFER)).toBe(true);
    expect(asksToBook(OFFER.replace("agendar", "confirmar"))).toBe(false);
    expect(asksToBook("Olá!")).toBe(false);
  });
});
