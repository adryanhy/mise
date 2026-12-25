import Link from "next/link";
import { Icon, type IconName } from "@/components/icon";
import { EmptyState } from "@/components/screen-state";
import { StatusPill } from "@/components/status-pill";
import { buttonClass } from "@/components/styles";
import { findNext, shortestOffers, withFreeTimes } from "@/lib/agenda-rows";
import { businessNow } from "@/lib/business-date";
import { dayNumber, longDate, untilText, weekdayShort } from "@/lib/day-text";
import { handoffTitle } from "@/lib/handoff-text";
import { getTerms } from "@/lib/terms";
import type { AgendaItem, DayAgenda } from "@/server/panel/agenda";
import { findFreeSlots, getClinicInfo, getDayAgenda } from "../demo-actions";
import { AgendaHeader } from "./agenda-header";

type T = ReturnType<typeof getTerms>["t"];

async function readDay(date: string): Promise<DayAgenda> {
  const day = await getDayAgenda(date);
  if (!day.ok) throw new Error("The date of the agenda is not valid");
  return day;
}

/** Without a date: today or, when it is closed, the next open day. */
async function readAgenda(date: string | undefined): Promise<DayAgenda> {
  const today = businessNow(new Date()).date;
  const agenda = await readDay(date ?? today);
  const [firstOpen] = agenda.openDays;
  if (date || !firstOpen || firstOpen === today) return agenda;
  return readDay(firstOpen);
}

async function readFreeTimes(date: string): Promise<string[]> {
  const { procedures } = await getClinicInfo();
  const answers = await Promise.all(
    shortestOffers(procedures).map((offer) =>
      findFreeSlots({ ...offer, date }),
    ),
  );
  return answers
    .flatMap((answer) => (answer.ok ? answer.slots : []))
    .map(({ startsAt }) => businessNow(new Date(startsAt)).time);
}

const talkHref = (id: string) => `/conversas?conversa=${id}`;

const details = (item: AgendaItem) =>
  [item.procedure, item.packageLabel, item.professional]
    .filter(Boolean)
    .join(" · ");

const byAgent = ({ isNew }: AgendaItem) =>
  `agendou com o agente${isNew ? ", agora" : ""}`;

function nextStatus(item: AgendaItem): string {
  const { status, reminderSentAt, source } = item;
  const isPending = status === "pending";
  const notes = [
    isPending ? "Pendente" : "Confirmado",
    isPending && reminderSentAt && "sem resposta ao lembrete",
    source === "agent" && byAgent(item),
  ];
  return notes.filter(Boolean).join(" · ");
}

export async function Agenda({
  date: asked,
  segment,
}: {
  date: string | undefined;
  segment: string;
}) {
  const { date, openDays, appointments } = await readAgenda(asked);
  const { t } = getTerms(segment);
  const now = new Date();
  const isToday = date === businessNow(now).date;
  const bookHref = `/agendar?data=${date}`;
  const isEmpty = appointments.length === 0;

  const next = isToday ? findNext(appointments, now) : undefined;
  const rows = isEmpty
    ? []
    : withFreeTimes(appointments, await readFreeTimes(date)).filter(
        (row) => row.type === "free" || row.item !== next,
      );

  return (
    <>
      <AgendaHeader date={date} bookHref={bookHref} isSoft={isEmpty} />
      <Days days={openDays} chosen={date} />
      {isEmpty ? (
        <Empty isToday={isToday} bookHref={bookHref} t={t} />
      ) : (
        <>
          {next && <NextBlock item={next} now={now} />}
          <Totals items={appointments} />
          <ul>
            {rows.map((row) => (
              <li
                key={row.type === "free" ? row.time : row.item.id}
                className={`border-t border-line px-1.5 py-3 ${row.type === "appointment" && row.item.isNew ? "animate-new" : ""}`}
              >
                {row.type === "free" ? (
                  <FreeRow
                    time={row.time}
                    href={`${bookHref}&hora=${row.time}`}
                  />
                ) : (
                  <AppointmentRow item={row.item} t={t} />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Days({ days, chosen }: { days: string[]; chosen: string }) {
  return (
    <nav aria-label="Dias" className="-mx-1 mt-3">
      <ul className="flex flex-wrap gap-1 md:gap-1.5">
        {days.map((day) => (
          <li key={day} className="grid min-w-11 flex-1">
            <Link
              href={`/?data=${day}`}
              aria-label={longDate(day)}
              aria-current={day === chosen ? "date" : undefined}
              className="flex min-h-12 flex-col items-center justify-center rounded-input bg-surface-2 text-[0.6875rem] font-semibold text-muted tabular-nums aria-[current]:bg-ink aria-[current]:text-bg"
            >
              {weekdayShort(day)}
              <span
                className={`font-display text-base leading-tight font-bold ${day === chosen ? "" : "text-ink"}`}
              >
                {dayNumber(day)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function NextBlock({ item, now }: { item: AgendaItem; now: Date }) {
  const isPending = item.status === "pending";
  const until = untilText(new Date(item.startsAt).getTime() - now.getTime());
  return (
    <section
      aria-label="Próximo"
      className="on-brand mt-3 rounded-block bg-brand px-4.5 py-4 text-on-brand"
    >
      <p className="flex items-center gap-1.5 text-cap font-bold">
        <Icon name="clock" />
        Próximo · {until}
      </p>
      <p className="mt-1.5 font-display text-hero leading-none font-extrabold tracking-display tabular-nums">
        {item.time}
      </p>
      <h2 className="mt-1.5 text-lg font-bold">{item.clientName}</h2>
      <p className="mt-0.5 text-sm">{details(item)}</p>
      <p className="mt-2.5 inline-flex items-center gap-1.5 rounded-2xl bg-on-brand-chip px-2.5 py-1.25 text-cap font-bold">
        <Icon name={isPending ? "clock" : "check"} />
        {nextStatus(item)}
      </p>
      {isPending && item.conversationId && (
        <Link
          href={talkHref(item.conversationId)}
          className={`mt-3.5 w-full ${buttonClass.onBrand}`}
        >
          Abrir conversa
        </Link>
      )}
    </section>
  );
}

function Totals({ items }: { items: AgendaItem[] }) {
  const count = (status: AgendaItem["status"]) =>
    items.filter((item) => item.status === status).length;
  const confirmed = count("confirmed");
  const pending = count("pending");
  const missed = count("missed");
  const totals: [number, string, IconName, string][] = [
    [
      confirmed,
      confirmed === 1 ? "confirmada" : "confirmadas",
      "check",
      "text-ok-ink",
    ],
    [
      pending,
      pending === 1 ? "pendente" : "pendentes",
      "clock",
      "text-pend-ink",
    ],
    [
      missed,
      missed === 0 ? "faltas" : missed === 1 ? "faltou" : "faltaram",
      "cross",
      "text-miss-ink",
    ],
  ];
  return (
    <ul
      aria-label="Totais do dia"
      className="mt-3 flex flex-wrap gap-x-2.5 px-1.5 pb-2 text-cap font-bold"
    >
      {totals.map(([total, label, icon, color]) => (
        <li
          key={icon}
          className={`flex items-center gap-1.25 ${total > 0 ? color : "text-muted"}`}
        >
          {total > 0 && <Icon name={icon} />}
          <span className="font-display text-time font-extrabold tabular-nums">
            {total}
          </span>
          {label}
        </li>
      ))}
    </ul>
  );
}

const timeClass =
  "min-w-14 flex-none font-display text-time font-bold tracking-[-0.02em] tabular-nums";

function FreeRow({ time, href }: { time: string; href: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-muted">
      <span className={timeClass}>{time}</span>
      <span className="min-w-0 flex-1 basis-24 font-semibold">
        Horário livre
      </span>
      <Link
        href={href}
        aria-label={`Agendar às ${time}`}
        className="grid size-[44px] flex-none place-items-center rounded-full border-[1.5px] border-dashed border-field-line"
      >
        <Icon name="plus" className="size-5" />
      </Link>
    </div>
  );
}

const statuses = {
  confirmed: ["ok", "Confirmado"],
  pending: ["pending", "Pendente"],
  missed: ["missed", "Faltou"],
  cancelled: ["neutral", "Cancelado"],
} as const;

function AppointmentRow({ item, t }: { item: AgendaItem; t: T }) {
  // Only while the reception can still do something about this appointment.
  const needsYou =
    item.handoffReason !== null &&
    (item.status === "pending" || item.status === "confirmed");
  const [tone, status] = statuses[item.status];
  return (
    <div
      className={`flex flex-wrap gap-x-3 gap-y-2 ${needsYou ? "items-start" : "items-center"}`}
    >
      <span className={timeClass}>{item.time}</span>
      <div className="min-w-0 flex-1 basis-24">
        <h2 className="font-bold">{item.clientName}</h2>
        <p className="text-cap text-muted">
          {details(item)}
          {item.source === "agent" && ` · ${byAgent(item)}`}
        </p>
        {needsYou && item.conversationId && (
          <Link
            href={talkHref(item.conversationId)}
            aria-label={`Abrir conversa com ${item.clientName}`}
            className={`mt-2 ${buttonClass.small}`}
          >
            Abrir conversa
          </Link>
        )}
      </div>
      {needsYou ? (
        <StatusPill tone="pending" icon="alert">
          {handoffTitle(item.handoffReason, t)}
        </StatusPill>
      ) : (
        <StatusPill tone={tone}>{status}</StatusPill>
      )}
    </div>
  );
}

function Empty({
  isToday,
  bookHref,
  t,
}: {
  isToday: boolean;
  bookHref: string;
  t: T;
}) {
  // "Nenhuma sessão hoje. Quando uma cliente agendar..."
  const [title = "", ...rest] = t("agenda_vazia").split(/(?<=\.) /);
  return (
    <EmptyState
      icon="calendar"
      title={
        isToday
          ? title.replace(/\.$/, "")
          : `Nenhuma ${t("atendimento")} neste dia`
      }
      text={rest.join(" ")}
      action={
        <Link href={bookHref} className={buttonClass.primary}>
          Novo agendamento
        </Link>
      }
    />
  );
}
