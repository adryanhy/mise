import "server-only";
import type {
  AppointmentStatus,
  ConversationState,
  HandoffReason,
  MessageAuthor,
} from "@/generated/prisma/client";
import { businessNow } from "@/lib/business-date";
import { quotesOnly } from "@/lib/money";
import { idSchema, receptionMessageSchema } from "@/lib/validation/panel";
import { addMessage } from "@/server/agent/messages";
import { listBooked } from "@/server/agent/reminder";
import { isBusy } from "@/server/agent/turn";
import { forgetOldTalk } from "@/server/demo/cleanup";
import { lockStore } from "@/server/store/lock";
import { withUserStore, type Tx } from "@/server/with-store";

const LISTED = 100;
const MESSAGES = 200;
const PREVIEW = 120;
const UNDO_MS = 10_000;

export type ConversationSummary = {
  id: string;
  clientName: string;
  state: ConversationState;
  /** Why it waits for the reception. */
  handoffReason: HandoffReason | null;
  /** While it waits for the reception, the last one of the client. */
  lastMessage: { author: MessageAuthor; body: string } | null;
  /** ISO, in UTC, as every instant of these answers. */
  lastMessageAt: string;
  /** The agent is writing an answer. */
  agentBusy: boolean;
};

export type PanelMessage = {
  id: string;
  author: MessageAuthor;
  /** Only of the reception. */
  authorName: string | null;
  body: string;
  createdAt: string;
};

export type ConversationDetail = Omit<ConversationSummary, "lastMessage"> & {
  /** `date` is `YYYY-MM-DD` and `time` is `HH:MM`, in São Paulo. */
  nextAppointment: {
    procedure: string;
    date: string;
    time: string;
    status: AppointmentStatus;
  } | null;
  /**
   * The last 200, the oldest first. `isFromPriceTable`: the agent wrote prices,
   * and the store has all of them now.
   */
  messages: (PanelMessage & { isFromPriceTable: boolean })[];
};

export type Author = { id: string; name: string };
type NotFound = { ok: false; error: "NOT_FOUND" };
export type ChangeResult =
  | { ok: true }
  | {
      ok: false;
      error: "INVALID" | "NOT_FOUND" | "NOT_ALLOWED";
    };

const NOT_FOUND: NotFound = { ok: false, error: "NOT_FOUND" };
const NOT_ALLOWED: ChangeResult = { ok: false, error: "NOT_ALLOWED" };

const select = {
  id: true,
  clientId: true,
  state: true,
  handoffReason: true,
  lastMessageAt: true,
  agentBusySince: true,
  handedBackAt: true,
  client: { select: { name: true } },
} as const;

const find = (tx: Tx, storeId: string, id: string) =>
  tx.conversation.findFirst({ where: { id, storeId }, select });

/** Only what needs the reception comes first, and then the newest. */
export async function listConversations(
  userId: string,
  now: Date = new Date(),
): Promise<ConversationSummary[]> {
  return withUserStore(userId, async (tx, storeId) => {
    await forgetOldTalk(tx, storeId, now);
    const read = (state: object, take: number, messages = {}) =>
      tx.conversation.findMany({
        where: { storeId, state },
        select: {
          ...select,
          messages: {
            where: messages,
            select: { author: true, body: true },
            orderBy: { createdAt: "desc" as const },
            take: 1,
          },
        },
        orderBy: [{ lastMessageAt: "desc" as const }, { id: "asc" as const }],
        take,
      });
    // What the client asked says more than "Já chamei a recepção".
    const waiting = await read({ equals: "needs_reception" }, LISTED, {
      author: "client",
    });
    const others = await read(
      { not: "needs_reception" },
      LISTED - waiting.length,
    );
    return [...waiting, ...others].map(({ messages: [last], ...row }) => ({
      ...summaryOf(row, now),
      lastMessage: last
        ? { ...last, body: [...last.body].slice(0, PREVIEW).join("") }
        : null,
    }));
  });
}

/** How many conversations wait for the reception. */
export async function countWaiting(
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  return withUserStore(userId, async (tx, storeId) => {
    await forgetOldTalk(tx, storeId, now);
    return tx.conversation.count({
      where: { storeId, state: "needs_reception" },
    });
  });
}

function summaryOf(
  row: NonNullable<Awaited<ReturnType<typeof find>>>,
  now: Date,
) {
  return {
    id: row.id,
    clientName: row.client.name,
    state: row.state,
    handoffReason: row.handoffReason,
    lastMessageAt: row.lastMessageAt.toISOString(),
    agentBusy: isBusy(row, now),
  };
}

/** The last messages, the oldest first. */
export async function readMessages(
  tx: Tx,
  storeId: string,
  conversationId: string,
): Promise<PanelMessage[]> {
  const rows = await tx.message.findMany({
    where: { storeId, conversationId },
    select: {
      id: true,
      author: true,
      authorName: true,
      body: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: MESSAGES,
  });
  return rows
    .reverse()
    .map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

async function readPrices(tx: Tx, storeId: string): Promise<Set<number>> {
  const select = { priceCents: true };
  const procedures = await tx.procedure.findMany({
    where: { storeId, active: true },
    select,
  });
  const packages = await tx.package.findMany({
    where: { storeId, procedure: { active: true } },
    select,
  });
  return new Set([...procedures, ...packages].map((row) => row.priceCents));
}

/** `userId` always comes from `requireUser`, here and in the functions below. */
export async function getConversation(
  userId: string,
  conversationId: unknown,
  now: Date = new Date(),
): Promise<{ ok: true; conversation: ConversationDetail } | NotFound> {
  const id = idSchema.safeParse(conversationId);
  if (!id.success) return NOT_FOUND;
  return withUserStore(userId, async (tx, storeId) => {
    await forgetOldTalk(tx, storeId, now);
    const row = await find(tx, storeId, id.data);
    if (!row) return NOT_FOUND;
    const [next] = await listBooked(tx, storeId, row.clientId, now);
    const messages = await readMessages(tx, storeId, row.id);
    const prices = await readPrices(tx, storeId);
    return {
      ok: true as const,
      conversation: {
        ...summaryOf(row, now),
        nextAppointment: next
          ? {
              procedure: next.procedure,
              date: next.date,
              time: next.time,
              status: next.status,
            }
          : null,
        messages: messages.map((message) => ({
          ...message,
          isFromPriceTable:
            message.author === "agent" && quotesOnly(message.body, prices),
        })),
      },
    };
  });
}

type Found = NonNullable<Awaited<ReturnType<typeof find>>>;
type Change = {
  data: { state: ConversationState; handedBackAt: Date | null };
  event: string;
};

/**
 * Changes who answers and writes it in the conversation. An answer that the
 * agent is still writing loses its mark, so it is never saved.
 */
async function change(
  userId: string,
  conversationId: unknown,
  now: Date,
  decide: (row: Found, time: string) => Change | ChangeResult,
): Promise<ChangeResult> {
  const id = idSchema.safeParse(conversationId);
  if (!id.success) return NOT_FOUND;
  return withUserStore<ChangeResult>(userId, async (tx, storeId) => {
    // The agent takes the same lock before it saves an answer.
    await lockStore(tx, storeId);
    const row = await find(tx, storeId, id.data);
    if (!row) return NOT_FOUND;
    const decision = decide(row, businessNow(now).time);
    if ("ok" in decision) return decision;
    await addMessage(
      tx,
      {
        storeId,
        conversationId: row.id,
        author: "system",
        body: decision.event,
      },
      now,
    );
    await tx.conversation.update({
      where: { id: row.id },
      data: { ...decision.data, handoffReason: null, agentBusySince: null },
    });
    return { ok: true };
  });
}

/** Also in the middle of an answer of the agent. A second call changes nothing. */
export async function takeOver(
  author: Author,
  conversationId: unknown,
  now: Date = new Date(),
): Promise<ChangeResult> {
  return change(author.id, conversationId, now, ({ state }, time) =>
    state === "with_reception"
      ? { ok: true }
      : {
          data: { state: "with_reception", handedBackAt: null },
          event: `${author.name} assumiu às ${time}`,
        },
  );
}

export async function handBack(
  author: Author,
  conversationId: unknown,
  now: Date = new Date(),
): Promise<ChangeResult> {
  return change(author.id, conversationId, now, ({ state }, time) => {
    if (state === "agent") return { ok: true };
    if (state !== "with_reception") return NOT_ALLOWED;
    return {
      data: { state: "agent", handedBackAt: now },
      event: `${author.name} devolveu ao agente às ${time}`,
    };
  });
}

/** Only in the first 10 seconds, while the agent still has it. */
export async function undoHandBack(
  author: Author,
  conversationId: unknown,
  now: Date = new Date(),
): Promise<ChangeResult> {
  return change(author.id, conversationId, now, (row, time) => {
    const since = row.handedBackAt?.getTime() ?? -Infinity;
    if (row.state !== "agent" || now.getTime() - since >= UNDO_MS) {
      return NOT_ALLOWED;
    }
    return {
      data: { state: "with_reception", handedBackAt: null },
      event: `${author.name} assumiu às ${time}`,
    };
  });
}

/** Only after `takeOver`, so that the agent does not answer at the same time. */
export async function sendAsReception(
  author: Author,
  conversationId: unknown,
  text: unknown,
  now: Date = new Date(),
): Promise<ChangeResult> {
  const body = receptionMessageSchema.safeParse(text);
  if (!body.success) return { ok: false, error: "INVALID" };
  const id = idSchema.safeParse(conversationId);
  if (!id.success) return NOT_FOUND;
  return withUserStore<ChangeResult>(author.id, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const row = await find(tx, storeId, id.data);
    if (!row) return NOT_FOUND;
    if (row.state !== "with_reception") return NOT_ALLOWED;
    const lastMessageAt = await addMessage(
      tx,
      {
        storeId,
        conversationId: row.id,
        author: "reception",
        authorName: author.name,
        body: body.data,
      },
      now,
    );
    await tx.conversation.update({
      where: { id: row.id },
      data: { lastMessageAt },
    });
    return { ok: true };
  });
}
