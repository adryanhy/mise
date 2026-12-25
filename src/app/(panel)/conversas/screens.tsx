import Link from "next/link";
import { EmptyState } from "@/components/screen-state";
import { buttonClass } from "@/components/styles";
import { businessNow } from "@/lib/business-date";
import { shortDate } from "@/lib/day-text";
import { handoffText, handoffTitle } from "@/lib/handoff-text";
import {
  agoText,
  appointmentTime,
  deedText,
  isSolvedToday,
  momentText,
} from "@/lib/talk-text";
import { getTerms } from "@/lib/terms";
import type { ConversationSummary } from "@/server/panel/conversations";
import { getConversation, listConversations } from "../demo-actions";
import { ConversationList, type Row } from "./conversation-list";
import { Talk } from "./talk";

const AGENT_LIST = "lista=agente";
const listHref = (showsAgent: boolean) =>
  showsAgent ? `/conversas?${AGENT_LIST}` : "/conversas";

export async function ListScreen({
  showsAgent,
  segment,
}: {
  showsAgent: boolean;
  segment: string;
}) {
  const conversations = await listConversations();
  const { t } = getTerms(segment);
  const now = new Date();

  const toRow = (item: ConversationSummary): Row => {
    const isWaiting = item.state === "needs_reception";
    const isSolved = isSolvedToday(item, now);
    const body = item.lastMessage?.body ?? "";
    return {
      id: item.id,
      href: `/conversas?conversa=${item.id}${showsAgent ? `&${AGENT_LIST}` : ""}`,
      name: item.clientName,
      time: isWaiting
        ? agoText(now.getTime() - Date.parse(item.lastMessageAt))
        : momentText(item.lastMessageAt, now),
      preview: isSolved ? deedText(body) : body,
      isByAgent: item.lastMessage?.author === "agent",
      kind: isWaiting
        ? "waiting"
        : item.state === "with_reception"
          ? "yours"
          : isSolved
            ? "solved"
            : "agent",
      pill: isWaiting
        ? handoffTitle(item.handoffReason, t)
        : item.state === "with_reception"
          ? "Com você"
          : item.agentBusy
            ? "Agente respondendo…"
            : null,
    };
  };

  return (
    <ConversationList
      rows={conversations.map(toRow)}
      showsAgent={showsAgent}
      hrefs={{ you: listHref(false), agent: listHref(true) }}
    />
  );
}

const statuses = {
  confirmed: "Confirmado",
  pending: "Pendente",
  missed: "Faltou",
  cancelled: "Cancelado",
};

export async function TalkScreen({
  id,
  showsAgent,
  segment,
}: {
  id: string;
  showsAgent: boolean;
  segment: string;
}) {
  const result = await getConversation(id);
  const back = listHref(showsAgent);
  if (!result.ok) {
    return (
      <EmptyState
        icon="chat"
        title="Conversa não encontrada"
        text="Ela pode ter sido apagada quando a demonstração recomeçou."
        action={
          <Link href={back} className={buttonClass.primary}>
            Ver as conversas
          </Link>
        }
      />
    );
  }

  const { conversation } = result;
  const { clientName, handoffReason, nextAppointment: next } = conversation;
  const { t } = getTerms(segment);
  const now = new Date();
  const today = businessNow(now).date;
  const isDemoClient = clientName.startsWith(t("cliente_demo"));
  return (
    <Talk
      id={id}
      back={back}
      clientName={clientName}
      appointment={
        next
          ? `${next.procedure} ${appointmentTime(next, now)} · ${statuses[next.status]}`
          : "Sem horário marcado"
      }
      state={conversation.state}
      agentBusy={conversation.agentBusy}
      handoff={{
        title: `${handoffTitle(handoffReason, t)} · ${agoText(now.getTime() - Date.parse(conversation.lastMessageAt))}`,
        text: handoffText(handoffReason, t),
      }}
      messages={conversation.messages.map(({ createdAt, ...message }) => {
        const { date, time } = businessNow(new Date(createdAt));
        return {
          ...message,
          time,
          day: date === today ? "Hoje" : shortDate(date),
        };
      })}
      placeholder={t("mensagem_para", {
        nome: isDemoClient ? clientName : clientName.split(" ")[0]!,
      })}
    />
  );
}
