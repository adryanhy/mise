"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FormError } from "@/components/form-error";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import {
  buttonClass,
  linkClass,
  optionClass,
  subtitleClass,
} from "@/components/styles";
import { useToast } from "@/components/toast";
import { businessNow } from "@/lib/business-date";
import {
  dayNumber,
  longDate,
  onWeekday,
  shortDate,
  weekdayName,
} from "@/lib/day-text";
import { formatCents } from "@/lib/money";
import type { Procedure, Professional } from "@/server/clinic/catalog";
import {
  bookByReception,
  findFreeSlots,
  sendReminder,
  undoBooking,
} from "../demo-actions";
import { ClientField, type ClientChoice } from "./client-field";
import { bookingError, missingText } from "./booking-text";

/** The other procedures wait behind "Ver todos". */
const FIRST_PROCEDURES = 3;
/** A little after the last moment when the server still undoes a booking. */
const CONFIRMATION_MS = 11_000;

const legendClass = "mb-2 block text-sm font-extrabold";

type Slots =
  /** The search that this answers, to ignore an old one. */
  { key: string; times: { time: string; startsAt: string }[] | null };

export function BookingForm({
  openDays,
  firstDate,
  firstTime,
  procedures,
  professionals,
  terms,
}: {
  openDays: string[];
  firstDate: string;
  firstTime: string | null;
  procedures: Procedure[];
  professionals: Professional[];
  terms: {
    client: string;
    theClient: string;
    newClient: string;
    procedure: string;
    procedures: string;
    professional: string;
  };
}) {
  const router = useRouter();
  const showToast = useToast();
  const [client, setClient] = useState<ClientChoice>({
    type: "search",
    found: null,
  });
  const [procedure, setProcedure] = useState<Procedure | null>(null);
  const [professional, setProfessional] = useState<Professional | null>(null);
  const [date, setDate] = useState(firstDate);
  // Kept when the search changes, and used only while it is a free time.
  const [chosenTime, setChosenTime] = useState(firstTime);
  const [asksConfirmation, setAsksConfirmation] = useState(true);
  const [showsAll, setShowsAll] = useState(
    procedures.length <= FIRST_PROCEDURES + 1,
  );
  const [slots, setSlots] = useState<Slots | null>(null);
  const [search, setSearch] = useState(0);
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);
  // A double click can arrive before React disables the button.
  const isLocked = useRef(false);
  // They get the focus when the button that had it goes away.
  const procedureGroup = useRef<HTMLFieldSetElement>(null);
  const timeGroup = useRef<HTMLFieldSetElement>(null);

  const procedureId = procedure?.id;
  const professionalId = professional?.id;
  const key = [procedureId, professionalId, date, search].join();
  const canSearch = Boolean(procedureId && professionalId);

  useEffect(() => {
    if (!procedureId || !professionalId) return;
    let isCurrent = true;
    findFreeSlots({ procedureId, professionalId, date })
      .catch(() => null)
      .then((answer) => {
        if (!isCurrent) return;
        const times = answer?.ok
          ? answer.slots.map(({ startsAt }) => ({
              startsAt,
              time: businessNow(new Date(startsAt)).time,
            }))
          : null;
        setSlots({ key, times });
      });
    return () => {
      isCurrent = false;
    };
  }, [key, procedureId, professionalId, date]);

  const isLoading = canSearch && slots?.key !== key;
  const times = canSearch && !isLoading ? slots?.times : undefined;
  const slot = times?.find(({ time }) => time === chosenTime);
  const nextDay = openDays.find((day) => day > date);
  const missing = missingText(
    {
      client,
      hasProcedure: procedure !== null,
      hasProfessional: professional !== null,
      hasTime: slot !== undefined,
    },
    terms,
  );

  function chooseProcedure(chosen: Procedure) {
    setProcedure(chosen);
    const [only, ...others] = chosen.professionalIds;
    if (others.length === 0) {
      setProfessional(professionals.find(({ id }) => id === only) ?? null);
    } else if (
      professional &&
      !chosen.professionalIds.includes(professional.id)
    ) {
      setProfessional(null);
    }
    setError("");
  }

  function searchAgain() {
    setSearch((count) => count + 1);
    timeGroup.current?.focus();
  }

  async function book() {
    if (missing || !procedure || !professional || !slot || isLocked.current) {
      return;
    }
    isLocked.current = true;
    setIsSending(true);
    setError("");
    const result = await bookByReception({
      client:
        client.type === "new"
          ? { name: client.name, phone: client.phone }
          : { id: client.found!.id },
      procedureId: procedure.id,
      professionalId: professional.id,
      startsAt: slot.startsAt,
    }).catch(() => null);
    if (result?.ok) {
      finish(result.appointmentId);
      return;
    }
    isLocked.current = false;
    setIsSending(false);
    const problem = bookingError(result?.error);
    setError(problem.text);
    if (problem.isTime) {
      setChosenTime(null);
      searchAgain();
    }
  }

  /** The timer and the message go on after this screen closes. */
  function finish(appointmentId: string) {
    // The reminder ends the right to undo, so it waits. When the tab closes
    // before, it is not sent.
    const timer = asksConfirmation
      ? setTimeout(() => {
          sendReminder(appointmentId).then(
            (sent) => {
              if (sent.ok) router.refresh();
              else
                showToast({
                  text: "A confirmação não foi enviada",
                  icon: "alert",
                });
            },
            () =>
              showToast({
                text: "A confirmação não foi enviada",
                icon: "alert",
              }),
          );
        }, CONFIRMATION_MS)
      : undefined;

    showToast({
      text: "Agendado",
      icon: "check",
      action: {
        label: "Desfazer",
        onPress: async () => {
          const undone = await undoBooking(appointmentId).catch(() => null);
          if (undone?.ok) {
            clearTimeout(timer);
            router.refresh();
          }
          showToast(
            undone?.ok
              ? { text: "Agendamento desfeito", icon: "check" }
              : { text: "Não deu para desfazer", icon: "alert" },
          );
        },
      },
    });
    router.push(`/?data=${date}`);
  }

  const visibleProcedures = showsAll
    ? procedures
    : procedures.slice(0, FIRST_PROCEDURES);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void book();
      }}
      noValidate
    >
      <div className="-ml-2 flex items-center gap-2">
        <Link
          href={`/?data=${date}`}
          aria-label="Fechar"
          className="grid size-[44px] flex-none place-items-center rounded-full"
        >
          <Icon name="close" className="size-5.5" />
        </Link>
        {/* Very large letters can only break the title there. */}
        <h1 className={`min-w-0 ${subtitleClass}`}>Novo agenda&shy;mento</h1>
      </div>

      {/* The fixed button never covers what has the focus. */}
      <div className="mt-4 space-y-5 **:scroll-mb-36">
        <ClientField value={client} onChange={setClient} terms={terms} />

        <fieldset ref={procedureGroup} tabIndex={-1} className="outline-hidden">
          <legend className={legendClass}>{capitalize(terms.procedure)}</legend>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2 tabular-nums">
            {visibleProcedures.map((item) => (
              <label key={item.id} className={optionClass}>
                <input
                  type="radio"
                  name="procedure"
                  checked={item.id === procedureId}
                  onChange={() => chooseProcedure(item)}
                  className="sr-only"
                />
                {item.name}
                <span className="text-badge font-semibold text-muted">
                  {item.durationMin} min · R$ {formatCents(item.priceCents)}
                </span>
              </label>
            ))}
            {!showsAll && (
              <button
                type="button"
                onClick={() => {
                  setShowsAll(true);
                  procedureGroup.current?.focus();
                }}
                className={`${optionClass} text-left`}
              >
                Ver todos
                <span className="text-badge font-semibold text-muted">
                  {procedures.length} {terms.procedures}
                </span>
              </button>
            )}
          </div>
        </fieldset>

        {procedure && (
          <fieldset>
            <legend className={legendClass}>
              {capitalize(terms.professional)}
            </legend>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-1.5">
              {professionals
                .filter(({ id }) => procedure.professionalIds.includes(id))
                .map((item) => (
                  <label
                    key={item.id}
                    className={`${optionClass} items-center text-center`}
                  >
                    <input
                      type="radio"
                      name="professional"
                      checked={item.id === professionalId}
                      onChange={() => {
                        setProfessional(item);
                        setError("");
                      }}
                      className="sr-only"
                    />
                    {item.name}
                  </label>
                ))}
            </div>
          </fieldset>
        )}

        <fieldset ref={timeGroup} tabIndex={-1} className="outline-hidden">
          <legend className={legendClass}>Horário · {longDate(date)}</legend>
          {procedure && professional && (
            <p className="-mt-1 mb-2 text-cap text-muted">
              Só horários livres para {procedure.durationMin} min com{" "}
              {professional.name}
            </p>
          )}
          {!canSearch && (
            <p className="text-cap text-muted">
              Escolha o {terms.procedure} e o {terms.professional} para ver os
              horários.
            </p>
          )}
          {isLoading && (
            <div aria-busy="true">
              <p role="status" className="sr-only">
                Carregando os horários
              </p>
              <Skeleton className="h-12" />
            </div>
          )}
          {times && times.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))] gap-2">
              {times.map(({ time }) => (
                <label
                  key={time}
                  className={`${optionClass} items-center px-1 font-display tabular-nums`}
                >
                  <input
                    type="radio"
                    name="time"
                    checked={time === slot?.time}
                    onChange={() => {
                      setChosenTime(time);
                      setError("");
                    }}
                    className="sr-only"
                  />
                  {time}
                </label>
              ))}
            </div>
          )}
          {times?.length === 0 && procedure && professional && (
            <div role="status">
              <p className="font-semibold">
                {professional.name} não tem {procedure.durationMin} min livres{" "}
                {onWeekday(date)}.
              </p>
              {nextDay ? (
                <button
                  type="button"
                  onClick={() => {
                    setDate(nextDay);
                    timeGroup.current?.focus();
                  }}
                  className={`mt-2 ${buttonClass.small}`}
                >
                  Ver {weekdayName(nextDay)}, {dayNumber(nextDay)}
                </button>
              ) : (
                <p className="text-cap text-muted">
                  É o último dia que dá para ver aqui.
                </p>
              )}
            </div>
          )}
          <FormError>
            {times === null && (
              <>
                Não deu para carregar os horários.
                <button
                  type="button"
                  onClick={searchAgain}
                  className={linkClass}
                >
                  Tentar de novo
                </button>
              </>
            )}
          </FormError>
        </fieldset>

        <label className="flex min-h-13 cursor-pointer items-center justify-between gap-3 rounded-input text-[0.9375rem] font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--focus)">
          <span className="min-w-0">
            Pedir confirmação na conversa
            <span className="block text-cap font-medium text-muted">
              O agente pergunta logo após o agendamento.
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={asksConfirmation}
            onChange={(event) => setAsksConfirmation(event.target.checked)}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className="relative h-[31px] w-[51px] flex-none rounded-full bg-field-line transition-colors duration-(--dur-fast) after:absolute after:top-[2px] after:left-[2px] after:size-[27px] after:rounded-full after:bg-white after:transition-transform after:duration-(--dur-fast) peer-checked:bg-brand peer-checked:after:translate-x-[20px]"
          />
        </label>
      </div>

      {/* Over the space that the layout leaves for the bar of tabs. */}
      <div className="sticky bottom-0 -mx-4 mt-6 -mb-28 border-t border-line bg-bg px-5 pt-2.5 pb-5.5 md:mb-0">
        <FormError>{error}</FormError>
        <p id="missing" className="mb-2 text-center text-cap text-muted">
          {missing}
        </p>
        <button
          type="submit"
          disabled={missing !== null || isSending}
          aria-describedby="missing"
          className={`w-full tabular-nums ${buttonClass.primary}`}
        >
          {isSending
            ? "Agendando…"
            : slot
              ? `Agendar · ${shortDate(date)} às ${slot.time}`
              : "Agendar"}
        </button>
      </div>
    </form>
  );
}

const capitalize = (text: string) => text[0]!.toUpperCase() + text.slice(1);
