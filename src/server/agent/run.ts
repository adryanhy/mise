import "server-only";
import { z } from "zod";
import type {
  ConversationState,
  HandoffReason,
  MessageAuthor,
} from "@/generated/prisma/client";
import { businessNow, fromDbDate, toDbDate } from "@/lib/business-date";
import { getEnv } from "@/lib/env";
import { getTerms } from "@/lib/terms";
import { clientMessageSchema } from "@/lib/validation/client-message";
import { hasInvalidCharacters, maxLength } from "@/lib/validation/text";
import {
  listPackages,
  listProcedures,
  listProfessionals,
} from "@/server/clinic/catalog";
import { forgetOldTalk } from "@/server/demo/cleanup";
import { lockStore } from "@/server/store/lock";
import { withUserStore, type Tx } from "@/server/with-store";
import {
  AgentError,
  askModel,
  type ChatMessage,
  type ToolResult,
  type ToolUse,
} from "./client";
import {
  asksToBook,
  bookingQuestion,
  claimsAnswer,
  claimsChange,
  isAtTime,
  type LastExchange,
} from "./confirmation";
import { addMessage } from "./messages";
import { checkNames, type Catalog } from "./names";
import { buildSystemPrompt } from "./prompt";
import {
  findReminder,
  listBooked,
  type Booked,
  type Reminder,
} from "./reminder";
import {
  acceptedBooking,
  clearAnswer,
  runTool,
  toolDefinitions,
  toolName,
  type Offered,
  type ToolContext,
  type ToolOutcome,
} from "./tools";
import { isBusy, readTurn, saveAnswer, serverReply, type TurnId } from "./turn";

export type AgentAction = { tool: string; ok: boolean };

export type RunAgentResult =
  | {
      ok: true;
      /** Empty when the reception answers, or when nothing was saved. */
      reply: string;
      actions: AgentAction[];
      /** The conversation is not with the agent any more. */
      handedOff: boolean;
    }
  | {
      ok: false;
      error:
        /** The message is not valid. */
        | "INVALID"
        | "NOT_FOUND"
        /** The agent is still answering the message before. */
        | "BUSY"
        /** Too many messages from this client. */
        | "LIMIT";
    };

const MAX_ROUNDS = 5;
/** For the whole answer, not for each round. */
const TIMEOUT_MS = 20_000;
const HISTORY = 20;
const MINUTE = 60_000;
const LIMITS = [
  { max: 10, windowMs: MINUTE },
  { max: 100, windowMs: 24 * 60 * MINUTE },
];
const NOT_YET = "Ainda não agendei.";
const [fitsMessage] = maxLength(2000);

type HistoryItem = { author: MessageAuthor; body: string };
type Started = {
  store: { name: string; segment: string };
  clientId: string;
  state: ConversationState;
  history: HistoryItem[];
  reminder: Reminder | null;
  booked: Booked[];
  /** False when the store used all the answers of the day. */
  hasCredit: boolean;
};

/**
 * Counts this answer, before the call that costs. False when the limit of the day
 * is over. The transaction already has the lock of the store.
 */
async function useCredit(tx: Tx, storeId: string, now: Date): Promise<boolean> {
  const { date } = businessNow(now);
  const { agentDay, agentAnswers, updatedAt } =
    await tx.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { agentDay: true, agentAnswers: true, updatedAt: true },
    });
  const isToday = agentDay !== null && fromDbDate(agentDay) === date;
  const used = isToday ? agentAnswers : 0;
  if (used >= getEnv().AGENT_DAILY_LIMIT) return false;
  await tx.store.update({
    where: { id: storeId },
    // The settings keep their version, so a tab open on them still saves.
    data: { agentDay: toDbDate(date), agentAnswers: used + 1, updatedAt },
  });
  return true;
}

/** Saves the message of the client and, if the agent answers, marks it busy. */
async function start(
  userId: string,
  conversationId: string,
  body: string,
  now: Date,
): Promise<Started | "NOT_FOUND" | "BUSY" | "LIMIT"> {
  return withUserStore(userId, async (tx, storeId) => {
    // Before reading, so that two messages at once do not both pass.
    await lockStore(tx, storeId);
    await forgetOldTalk(tx, storeId, now, conversationId);
    const conversation = await tx.conversation.findFirst({
      where: { id: conversationId, storeId },
      select: { clientId: true, state: true, agentBusySince: true },
    });
    if (!conversation) return "NOT_FOUND";
    const { clientId, state } = conversation;
    if (isBusy(conversation, now)) return "BUSY";
    const answers = state === "agent";

    for (const { max, windowMs } of LIMITS) {
      const sent = await tx.message.count({
        where: {
          storeId,
          author: "client",
          createdAt: { gt: new Date(now.getTime() - windowMs) },
          conversation: { clientId },
        },
      });
      if (sent >= max) return "LIMIT";
    }

    const lastMessageAt = await addMessage(
      tx,
      { storeId, conversationId, author: "client", body },
      now,
    );
    await tx.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt, ...(answers && { agentBusySince: now }) },
    });

    const store = await tx.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { name: true, segment: true },
    });
    const newest = await tx.message.findMany({
      // The events of the panel are not part of the talk.
      where: { storeId, conversationId, author: { not: "system" } },
      select: { author: true, body: true },
      orderBy: { createdAt: "desc" },
      take: HISTORY,
    });
    return {
      store,
      clientId,
      state,
      history: newest.reverse(),
      reminder: await findReminder(tx, storeId, clientId, now),
      booked: await listBooked(tx, storeId, clientId, now),
      hasCredit: answers && (await useCredit(tx, storeId, now)),
    };
  });
}

/**
 * Saves the answer, unless the reception took the conversation or another
 * answer started in the meantime. Returns the state after it.
 */
async function finish(
  userId: string,
  turn: TurnId,
  answer: { reply: string; handoff?: HandoffReason },
  at: Date,
): Promise<{ saved: boolean; state: ConversationState } | null> {
  return withUserStore(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const current = await readTurn(tx, storeId, turn);
    if (!current) return null;
    const { state, isOwn, isOpen } = current;
    if (isOpen) {
      await saveAnswer(tx, storeId, turn, answer, at);
      return { saved: true, state: answer.handoff ? "needs_reception" : state };
    }
    if (isOwn) {
      await tx.conversation.update({
        where: { id: turn.conversationId },
        data: { agentBusySince: null },
      });
    }
    return { saved: false, state };
  });
}

function toChat(history: HistoryItem[]): ChatMessage[] {
  const chat = history.map(({ author, body }) => ({
    role: author === "client" ? ("user" as const) : ("assistant" as const),
    content: body,
  }));
  // The API needs a message of the user first.
  return chat.slice(chat.findIndex(({ role }) => role === "user"));
}

function lastExchange(history: HistoryItem[]): LastExchange {
  const index = history.findLastIndex(({ author }) => author !== "client");
  const before = history[index];
  return {
    offer: before?.author === "agent" ? before.body : null,
    answer: history
      .slice(index + 1)
      .map(({ body }) => body)
      .join("\n"),
  };
}

/** With the names of the reminder, which may have left the catalog. */
const namesOf = (
  { procedures, professionals }: Catalog,
  { reminder }: ToolContext,
): Catalog =>
  reminder
    ? {
        procedures: [...procedures, { name: reminder.procedure }],
        professionals: [...professionals, { name: reminder.professional }],
      }
    : { procedures, professionals };

type Turn = {
  actions: AgentAction[];
  handoff?: HandoffReason;
  /** The answer that a tool saved together with a change. Nothing comes after. */
  saved?: string;
};

/** Runs a tool and notes in `turn` what it did. */
async function act(
  turn: Turn,
  context: ToolContext,
  name: string,
  input: unknown,
): Promise<ToolOutcome> {
  const { handoff } = turn;
  const outcome = await runTool({ ...context, handoff }, name, input);
  turn.actions.push({ tool: toolName(name), ok: outcome.ok });
  turn.handoff ??= outcome.handoff;
  turn.saved = outcome.reply;
  return outcome;
}

/**
 * The model can write "confirmado" without using the tool, or forget the answer
 * of the client. So a clear answer always counts, and a claim without a change
 * becomes the question again.
 */
async function settleReminder(
  turn: Turn,
  context: ToolContext,
  text: string,
): Promise<string> {
  const { reminder } = context;
  if (!reminder) return text;
  const status = clearAnswer(context);
  if (status) {
    const { ok } = await act(turn, context, "responder_confirmacao", {
      status,
    });
    // The reception changed something in the meantime.
    if (!ok) throw new AgentError("interrupted");
    return "";
  }
  return claimsAnswer(text) ? `Posso confirmar ${reminder.summary}?` : text;
}

/**
 * The same for "agendado". The server books what the client clearly accepted. A
 * claim that the schedule does not show never goes out: the client gets the
 * question again, what is really booked, or the reception.
 */
async function settleBooking(
  turn: Turn,
  context: ToolContext,
  catalog: Offered,
  booked: Booked[],
  text: string,
): Promise<string> {
  let tried = turn.actions.some(({ tool }) => tool === "agendar");
  const accepted = tried ? null : acceptedBooking(context, catalog);
  if (accepted) {
    await act(turn, context, "agendar", accepted);
    if (turn.saved !== undefined) return "";
    tried = true;
  }

  const claim = claimsChange(text);
  if (!claim) return text;
  if (claim === "booked") {
    if (booked.some((item) => isAtTime(text, item))) return text;
    const { offer } = context.exchange;
    const question =
      !tried && offer !== null && asksToBook(offer) && bookingQuestion(offer);
    // Only once: after that, a person helps more than the same question.
    if (question && !offer.startsWith(NOT_YET)) return `${NOT_YET} ${question}`;
    if (booked.length > 0) {
      const all = booked.map(({ summary }) => summary).join("; ");
      return `O que está na agenda para você: ${all}.`;
    }
  }
  throw new AgentError("false_claim");
}

/** Returns the answer, or sets `turn.handoff` or `turn.saved` instead of it. */
async function converse(
  turn: Turn,
  context: ToolContext,
  { store, history, booked }: Started,
): Promise<string> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const [procedures, professionals, packages] = await Promise.all([
    listProcedures(context.userId),
    listProfessionals(context.userId),
    listPackages(context.userId),
  ]);
  const catalog = { procedures, professionals };
  const system = buildSystemPrompt(
    store,
    catalog,
    context.now,
    context.reminder,
  );
  const { t } = getTerms(store.segment);
  const tools = toolDefinitions(context);
  const messages = toChat(history);

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const { content, text, toolUses } = await askModel(
      { system, tools, messages },
      signal,
    );
    if (toolUses.length === 0) {
      if (!fitsMessage(text) || hasInvalidCharacters(text, { multiline: true }))
        throw new AgentError("invalid_answer");
      const known = [
        store.name,
        // "Com a Equipe", "com a Recepção" and the word for the business.
        t("negocio"),
        t("aba_negocio"),
        t("transferencia"),
        t("transferencia_saude"),
        ...professionals.map(({ roleLabel }) => roleLabel),
        ...packages.map(({ name }) => name),
        ...history.map(({ body }) => body),
      ];
      const answer = checkNames(text, namesOf(catalog, context), known);
      if (answer === null) throw new AgentError("unknown_name");
      const settled = await settleReminder(turn, context, answer);
      return turn.saved === undefined
        ? settleBooking(turn, context, catalog, booked, settled)
        : settled;
    }
    // The client would get no answer about what these tools did.
    const isLast = round === MAX_ROUNDS;
    if (isLast && !toolUses.some(({ name }) => name === "passar_recepcao")) {
      break;
    }

    const results: ToolResult[] = [];
    const isHandoff = ({ name }: ToolUse) => name === "passar_recepcao";
    // The reason of the handoff goes together with a change.
    const [handoffs, others] = [
      toolUses.filter(isHandoff),
      toolUses.filter((item) => !isHandoff(item)),
    ];
    for (const { id, name, input } of [...handoffs, ...others]) {
      signal.throwIfAborted();
      const { ok, content } = await act(turn, context, name, input);
      if (turn.saved !== undefined) return "";
      results.push({
        type: "tool_result",
        tool_use_id: id,
        content,
        is_error: !ok,
      });
    }
    // The server writes the rest, so no opinion about health gets through.
    if (turn.handoff) return settleReminder(turn, context, "");
    messages.push(
      { role: "assistant", content },
      { role: "user", content: results },
    );
  }
  throw new AgentError("too_many_rounds");
}

/** Never the message of an unknown error, which could repeat the conversation. */
function codeOf(error: unknown): string {
  if (error instanceof AgentError) return error.code;
  return error instanceof Error ? error.name : "unknown";
}

/**
 * Saves a message of the client and answers it. The author, the client and the
 * store come from the server. `userId` always comes from `requireUser`.
 */
export async function runAgent(
  userId: string,
  conversationId: string,
  clientMessage: unknown,
  now: Date = new Date(),
): Promise<RunAgentResult> {
  const message = clientMessageSchema.safeParse(clientMessage);
  if (!message.success) return { ok: false, error: "INVALID" };
  if (!z.uuid().safeParse(conversationId).success) {
    return { ok: false, error: "NOT_FOUND" };
  }

  const startedAt = performance.now();
  const clock = () => new Date(now.getTime() + performance.now() - startedAt);
  const started = await start(userId, conversationId, message.data, now);
  if (typeof started === "string") return { ok: false, error: started };
  if (started.state !== "agent") {
    return { ok: true, reply: "", actions: [], handedOff: true };
  }

  const turn: Turn = { actions: [] };
  let reply = "";
  try {
    if (!started.hasCredit) throw new AgentError("daily_limit");
    const { store, clientId, history, reminder } = started;
    const exchange = lastExchange(history);
    const context = {
      userId,
      clientId,
      conversationId,
      exchange,
      reminder,
      segment: store.segment,
      now,
      clock,
    };
    reply = await converse(turn, context, started);
  } catch (error) {
    console.error(`Agent failed: ${codeOf(error)}`);
    turn.handoff ??= "unknown";
    turn.actions.push({ tool: "passar_recepcao", ok: true });
  }
  const { actions, handoff, saved } = turn;
  if (saved !== undefined) {
    return {
      ok: true,
      reply: saved,
      actions,
      handedOff: handoff !== undefined,
    };
  }
  if (handoff) reply = serverReply(started.store.segment, { handoff });

  const id = { conversationId, startedAt: now };
  const end = await finish(userId, id, { reply, handoff }, clock());
  if (!end) return { ok: false, error: "NOT_FOUND" };
  return {
    ok: true,
    reply: end.saved ? reply : "",
    actions,
    handedOff: end.state !== "agent",
  };
}
