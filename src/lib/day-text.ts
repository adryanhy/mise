import { addDays, weekdayOf } from "./business-date";

// Fixed lists, so that the server and the browser always write the same.
const WEEKDAYS = [
  "domingo",
  "segunda",
  "terça",
  "quarta",
  "quinta",
  "sexta",
  "sábado",
] as const;
const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

const capitalize = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** The number of the day, without a zero before it. */
export const dayNumber = (date: string) => Number(date.slice(8));

/** "quinta" */
export const weekdayName = (date: string) => WEEKDAYS[weekdayOf(date)]!;

/** "Quinta" */
export const weekdayTitle = (date: string) => capitalize(weekdayName(date));

/** "Qui" */
export const weekdayShort = (date: string) => weekdayTitle(date).slice(0, 3);

/** "na quinta" or "no sábado" */
export function onWeekday(date: string): string {
  const isMasculine = [0, 6].includes(weekdayOf(date));
  return `${isMasculine ? "no" : "na"} ${weekdayName(date)}`;
}

/** "Quinta, 24 de dezembro" */
export function longDate(date: string): string {
  const month = MONTHS[Number(date.slice(5, 7)) - 1]!;
  return `${weekdayTitle(date)}, ${dayNumber(date)} de ${month}`;
}

/** "qui, 24/12" */
export function shortDate(date: string): string {
  const weekday = weekdayName(date).slice(0, 3);
  return `${weekday}, ${date.slice(8)}/${date.slice(5, 7)}`;
}

/** "hoje", "sábado" or, from a week on, "sáb, 26/12" */
export function nearDay(date: string, today: string): string {
  if (date === today) return "hoje";
  return date > today && date < addDays(today, 7)
    ? weekdayName(date)
    : shortDate(date);
}

/** "9h" or "9h30" */
const hourText = (time: string) =>
  `${Number(time.slice(0, 2))}h${time.endsWith(":00") ? "" : time.slice(3)}`;

/** "Seg a sex, 9h às 19h · sáb, 9h às 13h". From Monday, without closed days. */
export function weekHours(
  days: { weekday: number; opensAt: string | null; closesAt: string | null }[],
): string {
  const groups: { names: string[]; hours: string }[] = [];
  let previous = "";
  for (const weekday of [1, 2, 3, 4, 5, 6, 0]) {
    const day = days.find((item) => item.weekday === weekday);
    const hours =
      day?.opensAt && day.closesAt
        ? `${hourText(day.opensAt)} às ${hourText(day.closesAt)}`
        : "";
    const name = WEEKDAYS[weekday]!.slice(0, 3);
    if (hours && hours === previous) groups.at(-1)!.names.push(name);
    else if (hours) groups.push({ names: [name], hours });
    previous = hours;
  }
  if (groups.length === 0) return "Nenhum dia aberto";
  const text = groups.map(({ names, hours }) => {
    const joiner = names.length > 2 ? " a " : " e ";
    const range = [...new Set([names[0], names.at(-1)])].join(joiner);
    return `${range}, ${hours}`;
  });
  return capitalize(text.join(" · "));
}

/** The time until something, rounded up: "em 18 min", "em 1 h 20 min". */
export function untilText(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return ["em", hours && `${hours} h`, rest && `${rest} min`]
    .filter(Boolean)
    .join(" ");
}
