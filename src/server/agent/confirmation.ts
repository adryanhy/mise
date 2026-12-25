import "server-only";
import { isBusinessDate } from "@/lib/business-date";
import { dayLabel } from "./dates";

/** What the agent and the client wrote just before an action. */
export type LastExchange = {
  /** The last message before the client answered, or null if not by the agent. */
  offer: string | null;
  /** Everything that the client wrote after it. */
  answer: string;
};

export type Choice = {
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
const DAY_AND_MONTH = /(?:\b(?:no )?dia )?(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/g;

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

/** A yes to "Posso cancelar?". Without "vou" or "quero", which can be a no. */
const YES_CANCEL = new Set(
  words(`
    sim s ss ok okay pode claro certo isso cancela cancele cancelar desmarca
    desmarque desmarcar 👍 👌 ✅
  `),
);

/** Whole expressions, because their words alone can mean something else. */
const YES_PHRASES: [RegExp, string][] = [
  [/\bclaro que sim\b/g, "sim"],
  [/\bcom (?:toda )?certeza\b/g, "sim"],
  [/\bsem (?:duvidas?|problemas?)\b/g, "sim"],
  [/\b(?:estarei|vou estar) (?:la|ai)\b/g, "sim"],
  // "Vou confirmar" is for later.
  [
    /\b(?:eu )?vou(?: sim| querer)?\b(?! (?:confirm|marc|agend|reserv|cancel|desmarc))/g,
    "sim",
  ],
  [/\bque (?:bom|otimo)\b/g, " "],
];

/** "Não" alone is not here: it can be a no to the date, or only a "not yet". */
const NOT_COMING =
  /\bnao (?:vou (?:mais )?(?:poder|conseguir)|vou|posso|consigo|poderei|conseguirei|irei|vai dar)(?: mais)?(?: (?:ir|comparecer))?\b/g;
const CANCEL =
  /\b(?:(?:pode|quero|preciso|vou) )?(?:cancel(?:a|e|ar)|desmar(?:ca|que|car))\b/g;
const SORRY = new Set(
  words("infelizmente desculpa desculpe 👎 ❌ 😢 😞 😔 😕"),
);

/** The answer without courtesies and without the date and the time asked. */
function normalize(answer: string, choice: Choice): string {
  const [, month, day] = choice.date.split("-").map(Number);
  const [hour, minute] = choice.time.split(":").map(Number);
  return (
    plain(answer)
      .replace(/\s+/g, " ")
      .replace(/[\u{FE0F}\u{1F3FB}-\u{1F3FF}]/gu, "")
      .replace(/[:;]-?\)/g, " ")
      // Only as a whole: "pode ser à tarde" asks for another time.
      .replace(
        /\b(?:bom dia|boa tarde|boa noite|ate la|n?es[st]e dia|(?:pra|para|por) mim)\b/g,
        " ",
      )
      // A part of this booking goes away. Any digit that stays is a refusal.
      .replace(TIME, (found) =>
        timesIn(found)[0] === choice.time ? " " : found,
      )
      .replace(DAY_AND_MONTH, (found, d, m) =>
        Number(d) === day && Number(m) === month ? " " : found,
      )
      .replace(/\b(?:no )?dia (\d{1,2})(?![\d/:h])/g, (found, d) =>
        Number(d) === day ? " " : found,
      )
      .replace(/\bas (\d{1,2})(?![\d/:h])/g, (found, h) =>
        Number(h) === hour && minute === 0 ? " " : found,
      )
  );
}

/**
 * Whether the answer is a yes and nothing else. A list of refusals never ends
 * ("mudei de ideia"), so every word must be known: a yes, a courtesy or a part
 * of this booking. Anything else, and the agent only asks again.
 */
function isPlainYes(answer: string, choice: Choice): boolean {
  let rest = normalize(answer, choice);
  for (const [phrase, meaning] of YES_PHRASES) {
    rest = rest.replace(phrase, meaning);
  }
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

/** The same rule for "não vou", "não posso ir" and "cancela". */
function isPlainNo(answer: string, choice: Choice): boolean {
  const text = normalize(answer, choice);
  // Never both: "não vou cancelar" and "não cancela" keep the time.
  const no = /\bnao\b/.test(text) ? NOT_COMING : CANCEL;
  const rest = text.replace(no, " ");
  return (
    rest !== text &&
    words(rest).every((word) => NEUTRAL.has(word) || SORRY.has(word))
  );
}

function isYesToCancel(answer: string, choice: Choice): boolean {
  const said = words(normalize(answer, choice));
  return (
    said.some((word) => YES_CANCEL.has(word)) &&
    said.every((word) => YES_CANCEL.has(word) || NEUTRAL.has(word))
  );
}

/** Whether the message is about exactly this time, and only this one. */
function isAbout(text: string, choice: Choice): boolean {
  return (
    isAtTime(text, choice) &&
    text.includes(plain(choice.procedure)) &&
    text.includes(plain(choice.professional)) &&
    !choice.otherProfessionals.some((name) => text.includes(plain(name)))
  );
}

/** "Está confirmada", "cancelei": wrong while the reminder has no answer. */
export const claimsAnswer = (text: string): boolean =>
  /\b(?:confirm|cancel|desmarc)(?:ad[oa]s?|ei|amos)\b/.test(plain(text));

// Some words of a text that says that something happened to the schedule.
const BOOKED =
  /\b(?:agend|marc|reserv|confirm)(?:ad[oa]s?|ei|amos)\b|\bmarquei\b|\bgaranti(?:d[oa]s?|mos)?\b/g;
const CANCELLED =
  /\b(?:cancel|desmarc|remarc)(?:ad[oa]s?|ei|amos)\b|\b(?:des|re)marquei\b/g;
/** Before the word, in the same clause, these make it something else. */
const NOT_A_CLAIM =
  /\b(?:(?:nao|nada|nenhum[a]?(?: \w+)?|nem)(?: \w+){0,2}|(?:posso|podemos|quer|queria|gostaria|deseja|prefere|vamos)\b[^\n]*|(?:ser|estiver|for|depois de|apos|antes de|com hora|hora|com horario)) $/;

/**
 * What the text says that was done: "Agendado!", "seu horário foi cancelado". A
 * question, an offer and "nada foi agendado" say nothing. It only finds the usual
 * words, so a mistake here must be harmless: see `settleBooking`.
 */
export function claimsChange(text: string): "booked" | "cancelled" | null {
  const clauses = plain(text)
    .split(/(?<=[.!?,;:\n])/)
    .filter((clause) => !clause.endsWith("?"));
  const has = (pattern: RegExp) =>
    clauses.some((clause) =>
      [...clause.matchAll(pattern)].some(
        ({ index }) => !NOT_A_CLAIM.test(clause.slice(0, index)),
      ),
    );
  if (has(CANCELLED)) return "cancelled";
  return has(BOOKED) ? "booked" : null;
}

/** Whether every date and time of the text, at least one of each, is this one. */
export const isAtTime = (
  text: string,
  { date, time }: Pick<Choice, "date" | "time">,
): boolean =>
  isOnly(timesIn(plain(text)), time) && isOnly(datesIn(text), date.slice(5));

/** The only day and time of the text, on `today` or after it. */
export function offeredTime(
  text: string,
  today: string,
): Pick<Choice, "date" | "time"> | null {
  const [time] = timesIn(plain(text));
  const [day] = datesIn(text);
  if (!time || !day) return null;
  const year = Number(today.slice(0, 4));
  const date = [`${year}-${day}`, `${year + 1}-${day}`].find(
    (value) => isBusinessDate(value) && value >= today,
  );
  return date && isAtTime(text, { date, time }) ? { date, time } : null;
}

/**
 * What "Posso confirmar ...?" and "Posso cancelar ...?" ask for. The message sent
 * right after a booking asks with 'Para confirmar, é só responder "sim"'.
 */
const askedFor = (text: string) =>
  [
    ...text.matchAll(
      /\bposso (agendar|confirmar|cancelar)\b|\bpara (confirmar), e so responder\b/g,
    ),
  ].map(([, asked, told]) => (asked ?? told)!);

/** The question "Posso agendar ...?" of the text, as the agent wrote it. */
export const bookingQuestion = (text: string): string | null =>
  /\bposso agendar [^?\n]+\?/i.exec(text)?.[0] ?? null;

export const asksToBook = (text: string): boolean =>
  isOnly(askedFor(plain(text)), "agendar");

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
    isAbout(text, choice) &&
    askedFor(text).every((action) => action === "agendar") &&
    isPlainYes(answer, choice)
  );
}

/**
 * The same check for the answer to a reminder. The agent must have asked about
 * this appointment, and the client must have clearly answered with `status`.
 */
export function wasAnswered(
  { offer, answer }: LastExchange,
  choice: Choice,
  status: "confirmed" | "cancelled",
): boolean {
  if (offer === null) return false;
  const text = plain(offer);
  const asked = askedFor(text);
  if (!isAbout(text, choice)) return false;
  if (isOnly(asked, "confirmar")) {
    return status === "confirmed"
      ? isPlainYes(answer, choice)
      : isPlainNo(answer, choice);
  }
  return (
    isOnly(asked, "cancelar") &&
    status === "cancelled" &&
    (isYesToCancel(answer, choice) || isPlainNo(answer, choice))
  );
}
