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
import { Columns } from "./columns";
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
  return (
    <List
      conversations={await listConversations()}
      showsAgent={showsAgent}
      segment={segment}
      hrefs={{ you: listHref(false), agent: listHref(true) }}
      hrefOf={(id) =>
        `/conversas?conversa=${id}${showsAgent ? `&${AGENT_LIST}` : ""}`
      }
    />
  );
}

/**
 * For the presentation: the list with a conversation next to it. Without `id`,
 * it is the one of the simulated client. Without `list`, the list is the one
 * that has the conversation, so it follows a call to the reception.
 */
export async function ColumnsScreen({
  id,
  list,
  segment,
}: {
  id?: string;
  list?: string;
  segment: string;
}) {
  const conversations = await listConversations();
  const demoClient = getTerms(segment).t("cliente_demo");
  const newest = conversations
    .filter(({ clientName }) => clientName.startsWith(demoClient))
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))[0];
  const openId = id ?? newest?.id;
  const open = conversations.find((item) => item.id === openId);
  const showsAgent = list ? list === "agente" : open?.state === "agent";
  const hrefOf = (of: string) => `/conversas?conversa=${of}`;
  // The filter changes only the list.
  const filterHref = (name: string) =>
    `/conversas?${id ? `conversa=${id}&` : ""}lista=${name}`;
  return (
    <Columns
      list={
        <List
          conversations={conversations}
          showsAgent={showsAgent}
          segment={segment}
          hrefs={{ you: filterHref("voce"), agent: filterHref("agente") }}
          hrefOf={hrefOf}
          openId={openId}
        />
      }
    >
      {openId ? (
        <TalkScreen
          key={openId}
          id={openId}
          showsAgent={showsAgent}
          segment={segment}
          isBeside
        />
      ) : (
        <EmptyState
          icon="chat"
          title="Nenhuma conversa aberta"
          text="Escolha uma na lista. A da simulação abre aqui sozinha."
        />
      )}
    </Columns>
  );
}

function List({
  conversations,
  showsAgent,
  segment,
  hrefs,
  hrefOf,
  openId,
}: {
  conversations: ConversationSummary[];
  showsAgent: boolean;
  segment: string;
  hrefs: { you: string; agent: string };
  hrefOf: (id: string) => string;
  openId?: string;
}) {
  const { t } = getTerms(segment);
  const now = new Date();

  const toRow = (item: ConversationSummary): Row => {
    const isWaiting = item.state === "needs_reception";
    const isSolved = isSolvedToday(item, now);
    const body = item.lastMessage?.body ?? "";
    return {
      id: item.id,
      href: hrefOf(item.id),
      isOpen: item.id === openId,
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
      hrefs={hrefs}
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
  isBeside = false,
}: {
  id: string;
  showsAgent: boolean;
  segment: string;
  /** Next to the list, in the presentation. */
  isBeside?: boolean;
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
  const start = conversation.messages[0]?.createdAt;
  return (
    <Talk
      id={id}
      isBeside={isBeside}
      back={back}
      clientName={clientName}
      details={
        next
          ? `${next.procedure} ${appointmentTime(next, now)} · ${statuses[next.status]}`
          : isBeside && isDemoClient && start
            ? `Conversa simulada · começou às ${businessNow(new Date(start)).time}`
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
