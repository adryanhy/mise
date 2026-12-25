import Link from "next/link";
import { Icon } from "@/components/icon";
import {
  displayClass,
  overtitleClass,
  roundButtonClass,
} from "@/components/styles";
import { businessNow } from "@/lib/business-date";
import { longDate, weekdayTitle } from "@/lib/day-text";

export function AgendaHeader({
  date,
  bookHref,
  isSoft = false,
}: {
  date: string;
  bookHref: string;
  /** When the screen has another button for the same. */
  isSoft?: boolean;
}) {
  const isToday = date === businessNow(new Date()).date;
  return (
    <div className="flex flex-wrap items-end gap-3 px-1">
      {/* The limit keeps "Segunda" in one line when the text is at 200%. */}
      <h1
        className={`-mr-3 min-w-0 ${displayClass} text-[length:min(var(--text-display),18vw)]!`}
      >
        <span className={overtitleClass}>{longDate(date)}</span>
        {isToday ? "Hoje" : weekdayTitle(date)}
      </h1>
      <Link
        href={bookHref}
        aria-label="Novo agendamento"
        className={`ml-auto ${roundButtonClass[isSoft ? "soft" : "ink"]}`}
      >
        <Icon name="plus" className="size-5.5" />
      </Link>
    </div>
  );
}
