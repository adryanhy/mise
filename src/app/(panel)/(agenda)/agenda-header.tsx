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
    <div className="flex items-end justify-between gap-3 px-1">
      <h1 className={`min-w-0 ${displayClass}`}>
        <span className={overtitleClass}>{longDate(date)}</span>
        {isToday ? "Hoje" : weekdayTitle(date)}
      </h1>
      <Link
        href={bookHref}
        aria-label="Novo agendamento"
        className={roundButtonClass[isSoft ? "soft" : "ink"]}
      >
        <Icon name="plus" className="size-5.5" />
      </Link>
    </div>
  );
}
