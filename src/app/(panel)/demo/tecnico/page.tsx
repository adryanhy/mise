import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { businessNow } from "@/lib/business-date";
import { getEnv } from "@/lib/env";
import { formatCents } from "@/lib/money";
import { getTerms } from "@/lib/terms";
import { toScheduleForm, WEEKDAY_NAMES } from "@/lib/validation/schedule-form";
import { getCurrentStore } from "@/server/auth";
import {
  findFreeSlots,
  getClientView,
  getClinicInfo,
  getConversation,
  getDayAgenda,
  listConversations,
  searchClients,
} from "../../demo-actions";
import { act } from "./action";
import { Refresh } from "./refresh";

// The answer of the agent takes up to 20 seconds.
export const maxDuration = 30;

/**
 * Every action of the panel in plain HTML, to test the demo before the real
 * screens, which replace it. Only with DEMO_MODE.
 */
export default async function TechnicalDemoPage({
  searchParams,
}: PageProps<"/demo/tecnico">) {
  if (!getEnv().DEMO_MODE) notFound();
  // It asks for the login. The layout explains a missing store.
  if (!(await getCurrentStore())) return null;

  const params = await searchParams;
  const read = (name: string) => {
    const value = params[name];
    return typeof value === "string" ? value : "";
  };
  const today = businessNow(new Date()).date;
  const asked = await getDayAgenda(read("dia") || today);
  const agenda = asked.ok ? asked : await getDayAgenda(today);
  if (!agenda.ok) notFound();
  const { date } = agenda;
  const outcome = /^[A-Z_]{1,30}$/.exec(read("resultado"))?.[0];

  const [info, conversations, selected, view] = await Promise.all([
    getClinicInfo(),
    listConversations(),
    getConversation(read("conversa")),
    getClientView(read("conversa")),
  ]);
  const { t } = getTerms(info.clinic.segment);
  const conversation = selected.ok ? selected.conversation : null;
  const procedure =
    info.procedures.find(({ id }) => id === read("procedimento")) ??
    info.procedures[0];
  const [free, found] = await Promise.all([
    procedure && findFreeSlots({ procedureId: procedure.id, date }),
    searchClients(""),
  ]);
  const hours = toScheduleForm(info.hours);

  const form = (action: string, label: string, fields?: ReactNode) => (
    <form action={act} data-acao={action}>
      <input type="hidden" name="acao" value={action} />
      <input type="hidden" name="dia" value={date} />
      <input type="hidden" name="conversa" value={conversation?.id ?? ""} />
      {fields}
      <button type="submit">[{label}]</button>
    </form>
  );
  const hidden = (name: string, value: string) => (
    <input type="hidden" name={name} value={value} />
  );
  const link = (changes: Record<string, string>) =>
    `/demo/tecnico?${new URLSearchParams({
      dia: date,
      conversa: conversation?.id ?? "",
      procedimento: procedure?.id ?? "",
      ...changes,
    })}`;

  return (
    <>
      <Refresh />
      <h1>Demo técnica</h1>
      {outcome && <p role="status">Resultado: {outcome}</p>}
      {form("recomecar", "Recomeçar demo")}
      <hr />

      <section id="cliente">
        <h2>{t("simulacao_rotulo")}</h2>
        <a href={link({ conversa: "" })}>Nova conversa</a>
        {view.ok && (
          <ol>
            {view.view.messages.map(({ id, from, body }) => (
              <li key={id}>
                {from === "client" ? t("cliente") : t("negocio")}: {body}
              </li>
            ))}
          </ol>
        )}
        {view.ok && view.view.agentBusy && <p>digitando…</p>}
        {form(
          "cliente",
          "Enviar como cliente",
          <input
            name="texto"
            aria-label="Mensagem da cliente"
            maxLength={500}
          />,
        )}
      </section>
      <hr />

      <section id="agenda">
        <h2>Agenda de {date}</h2>
        {agenda.openDays.map((day) => (
          <span key={day}>
            <a href={link({ dia: day })}>{day}</a>{" "}
          </span>
        ))}
        <ul>
          {agenda.appointments.map((item) => (
            <li key={item.id} data-agendamento={item.id}>
              {item.time} {item.clientName}, {item.procedure},{" "}
              {item.professional}, {item.status}
              {item.packageLabel && `, ${item.packageLabel}`}
              {item.isNew && ", novo"}
              {item.handoffReason && `, precisa de você: ${item.handoffReason}`}
              {form("lembrar", "Enviar lembrete", hidden("id", item.id))}
              {form("faltou", "Faltou", hidden("id", item.id))}
              {item.id === read("agendamento") &&
                form(
                  "desfazer_agendar",
                  "Desfazer agendamento",
                  hidden("id", item.id),
                )}
            </li>
          ))}
        </ul>
        <h3>Agendar pela recepção</h3>
        {info.procedures.map(({ id, name }) => (
          <span key={id}>
            <a href={link({ procedimento: id })}>{name}</a>{" "}
          </span>
        ))}
        {procedure &&
          form(
            "agendar",
            `Agendar ${procedure.name}`,
            <>
              {hidden("procedimento", procedure.id)}
              <select name="horario" aria-label="Horário">
                {free?.ok &&
                  free.slots.map((slot) => (
                    <option
                      key={slot.startsAt + slot.professionalId}
                      value={`${slot.professionalId}|${slot.startsAt}`}
                    >
                      {businessNow(new Date(slot.startsAt)).time}{" "}
                      {slot.professionalName}
                    </option>
                  ))}
              </select>
              <select name="cliente" aria-label={t("cliente")}>
                <option value="">{t("nova_cliente")}</option>
                {found.ok &&
                  found.clients.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
              </select>
              <input name="nome" placeholder="Nome fictício" />
              <input name="telefone" placeholder="(11) 90000-0099" />
            </>,
          )}
      </section>
      <hr />

      <section id="conversas">
        <h2>Conversas</h2>
        <ul>
          {conversations.map((item) => (
            <li key={item.id} data-conversa={item.id}>
              <a href={link({ conversa: item.id })}>{item.clientName}</a>{" "}
              {item.state}
              {item.handoffReason && ` (${item.handoffReason})`}
              {item.agentBusy && ", digitando…"}: {item.lastMessage?.body}
            </li>
          ))}
        </ul>
        {conversation && (
          <div id="conversa">
            <h3>
              {conversation.clientName}: {conversation.state}
            </h3>
            <p>
              Próximo:{" "}
              {conversation.nextAppointment
                ? Object.values(conversation.nextAppointment).join(" ")
                : "nenhum"}
            </p>
            <ol>
              {conversation.messages.map((message) => (
                <li key={message.id}>
                  {message.author}
                  {message.authorName && ` (${message.authorName})`}:{" "}
                  {message.body}
                </li>
              ))}
            </ol>
            {form("assumir", "Assumir")}
            {form(
              "responder",
              "Enviar como recepção",
              <input
                name="texto"
                aria-label="Mensagem da recepção"
                maxLength={1000}
              />,
            )}
            {form("devolver", "Devolver ao agente")}
            {form("desfazer_devolver", "Desfazer devolução")}
          </div>
        )}
      </section>
      <hr />

      <section id="clinica">
        <h2>{t("aba_negocio")}</h2>
        {info.procedures.map(({ id, name, priceCents }) => (
          <div key={id} data-procedimento={id}>
            {name}
            {form(
              "preco",
              "Salvar preço",
              <>
                {hidden("id", id)}
                <input
                  name="preco"
                  aria-label={`Preço de ${name}`}
                  defaultValue={formatCents(priceCents)}
                />
              </>,
            )}
          </div>
        ))}
        {form(
          "horarios",
          "Salvar horários",
          <>
            {hidden("scheduleUpdatedAt", hours.scheduleUpdatedAt)}
            {hours.weekdays.map(({ opensAt, closesAt }, day) => (
              <div key={day}>
                {WEEKDAY_NAMES[day]}
                <input
                  name={`opensAt-${day}`}
                  aria-label={`${WEEKDAY_NAMES[day]}, início`}
                  defaultValue={opensAt}
                />
                <input
                  name={`closesAt-${day}`}
                  aria-label={`${WEEKDAY_NAMES[day]}, fim`}
                  defaultValue={closesAt}
                />
              </div>
            ))}
          </>,
        )}
      </section>
    </>
  );
}
