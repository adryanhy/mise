import "server-only";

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

/** 14:30, 14h30, 14h */
const timesIn = (text: string) =>
  [...text.matchAll(/(?<!\d)(\d{1,2})(?::(\d{2})|\s?h(\d{2})?)(?!\d)/g)].map(
    ([, hour, colon, letter]) => `${pad(hour)}:${colon ?? letter ?? "00"}`,
  );

/** 29/12 */
const datesIn = (text: string) =>
  [...text.matchAll(/(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/g)].map(
    ([, day, month]) => `${pad(month)}-${pad(day)}`,
  );

const isOnly = (values: string[], expected: string) =>
  values.length > 0 && values.every((value) => value === expected);

/**
 * Whether the agent offered exactly this booking, and only this one, in the
 * message that the client has just answered. The model decides if the answer is
 * a yes. This check is what the model cannot skip, whatever the client writes.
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
    !/^\s*nao\b/.test(plain(answer))
  );
}
