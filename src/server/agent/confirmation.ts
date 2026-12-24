import "server-only";
import { dayLabel } from "./dates";

/** What the agent and the client wrote just before a booking. */
export type LastExchange = {
  /** The last message before the client answered, or null if not by the agent. */
  offer: string | null;
  /** Everything that the client wrote after it. */
  answer: string;
};

type Choice = {
  procedure: string;
  professional: string;
  /** The names of who else does the procedure. */
  otherProfessionals: string[];
  /** `YYYY-MM-DD` */
  date: string;
  /** `HH:MM` */
  time: string;
};

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const pad = (value = "") => value.padStart(2, "0");

const TIME = /(?<!\d)(\d{1,2})(?::(\d{2})|\s?h(\d{2})?)(?!\d)/g;
const DATE = /(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/g;

/** 14:30, 14h30, 14h */
const timesIn = (text: string) =>
  [...text.matchAll(TIME)].map(
    ([, hour, colon, letter]) => `${pad(hour)}:${colon ?? letter ?? "00"}`,
  );

/** 29/12 */
const datesIn = (text: string) =>
  [...text.matchAll(DATE)].map(([, day, month]) => `${pad(month)}-${pad(day)}`);

const isOnly = (values: string[], expected: string) =>
  values.length > 0 && values.every((value) => value === expected);

/** "siiim" and "sim" are the same word. */
const words = (text: string) =>
  plain(text)
    .replace(/(\p{L})\1+/gu, "$1")
    .match(/\p{L}+|[^\p{L}\s.,!;"'…-]/gu) ?? [];

const YES = new Set(
  words(`
    sim s ss yes ok okay okey pode podemos claro certo certeza confirmo
    confirma confirmar confirmado confirmada quero aceito isso exato
    exatamente combinado fechado beleza blz bora vamos perfeito otimo
    positivo marca marque marcar agenda agende agendar reserva reserve
    reservar uhum aham ta esta serve 👍 👌 ✅ 🆗 🤝
  `),
);

/** Words that change nothing in a yes. */
const NEUTRAL = new Set(
  words(`
    por favor pf pfv gentileza obrigado obrigada obg brigado brigada valeu
    muito bom oi ola entao ser com a o as de da do e me eu esse este essa
    nesse neste horario mesmo tudo bem
    😊 🙂 😀 😃 😄 😁 😉 🥰 😍 🙏 ❤ 🎉
  `),
);

/**
 * Whether the answer is a yes and nothing else. A list of refusals never ends
 * ("mudei de ideia"), so every word must be known: a yes, a courtesy or a part
 * of this booking. Anything else, and the agent only asks again.
 */
function isPlainYes(answer: string, choice: Choice): boolean {
  const [, month, day] = choice.date.split("-").map(Number);
  const [hour, minute] = choice.time.split(":").map(Number);
  const rest = plain(answer)
    .replace(/[\u{FE0F}\u{1F3FB}-\u{1F3FF}]/gu, "")
    .replace(/[:;]-?\)/g, " ")
    // Only as a whole: "pode ser à tarde" asks for another time.
    .replace(
      /\b(?:bom dia|boa tarde|boa noite|ate la|n?es[st]e dia|(?:pra|para|por) mim)\b/g,
      " ",
    )
    // A part of this booking goes away. Any digit that stays is a refusal.
    .replace(TIME, (found) => (timesIn(found)[0] === choice.time ? " " : found))
    .replace(DATE, (found, d, m) =>
      Number(d) === day && Number(m) === month ? " " : found,
    )
    .replace(/\b(?:no )?dia (\d{1,2})(?![\d/:h])/g, (found, d) =>
      Number(d) === day ? " " : found,
    )
    .replace(/\bas (\d{1,2})(?![\d/:h])/g, (found, h) =>
      Number(h) === hour && minute === 0 ? " " : found,
    );
  const booking = new Set(
    words(
      `${choice.procedure} ${choice.professional} ${dayLabel(choice.date)}`,
    ),
  );
  const said = words(rest);
  return (
    said.some((word) => YES.has(word)) &&
    said.every(
      (word) =>
        YES.has(word) ||
        NEUTRAL.has(word) ||
        (booking.has(word) && !/\d/.test(word)),
    )
  );
}

/**
 * Whether the agent offered exactly this booking, and only this one, in the
 * message that the client has just answered, and the answer is a plain yes. The
 * model cannot skip this check, whatever the client writes.
 */
export function wasOffered(
  { offer, answer }: LastExchange,
  choice: Choice,
): boolean {
  if (offer === null) return false;
  const text = plain(offer);
  return (
    isOnly(timesIn(text), choice.time) &&
    isOnly(datesIn(text), choice.date.slice(5)) &&
    text.includes(plain(choice.procedure)) &&
    text.includes(plain(choice.professional)) &&
    !choice.otherProfessionals.some((name) => text.includes(plain(name))) &&
    isPlainYes(answer, choice)
  );
}
