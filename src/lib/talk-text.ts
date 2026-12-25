import { businessNow } from "./business-date";
import { shortDate } from "./day-text";

/** "Renata Costa" is "RC". */
export function initials(name: string): string {
  const words = name.match(/\p{L}[\p{L}\p{M}]*/gu) ?? [];
  const [first = "", last = ""] = [words[0], words.slice(1).at(-1)];
  return (
    [...first].slice(0, 1).join("") + [...last].slice(0, 1).join("")
  ).toUpperCase();
}

/** How long something waits: "agora", "há 4 min", "há 2 h", "há 3 dias". */
export function agoText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "há 1 dia" : `há ${days} dias`;
}

/** The time of today, or the date of another day: "09:15", "qui, 24/12". */
export function momentText(instant: string, now: Date): string {
  const { date, time } = businessNow(new Date(instant));
  return date === businessNow(now).date ? time : shortDate(date);
}

/** "hoje, 10:30" or "sáb, 26/12, 09:00" */
export function appointmentTime(
  { date, time }: { date: string; time: string },
  now: Date,
): string {
  const day = date === businessNow(now).date ? "hoje" : shortDate(date);
  return `${day}, ${time}`;
}

const DEED = /^(Agendado|Confirmado): (.+?)(?:, com .*)?$/;

/** What the agent did, from its own message: "Agendou Laser hoje, às 15:00". */
export function deedText(body: string): string {
  const [, change, what] = DEED.exec(body) ?? [];
  if (!what) return body;
  return `${change === "Agendado" ? "Agendou" : "Confirmou"} ${what}`;
}

/** The agent answered today and does not wait for an answer of the client. */
export function isSolvedToday(
  {
    state,
    lastMessage,
    lastMessageAt,
  }: {
    state: string;
    lastMessage: { author: string; body: string } | null;
    lastMessageAt: string;
  },
  now: Date,
): boolean {
  return (
    state === "agent" &&
    lastMessage?.author === "agent" &&
    !lastMessage.body.trimEnd().endsWith("?") &&
    businessNow(new Date(lastMessageAt)).date === businessNow(now).date
  );
}
