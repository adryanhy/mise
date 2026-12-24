import "server-only";
import { z } from "zod";
import type {
  ConversationState,
  HandoffReason,
  MessageAuthor,
} from "@/generated/prisma/client";
import { getTerms } from "@/lib/terms";
import { clientMessageSchema } from "@/lib/validation/client-message";
import { hasInvalidCharacters, maxLength } from "@/lib/validation/text";
import {
  listPackages,
  listProcedures,
  listProfessionals,
} from "@/server/clinic/catalog";
import { lockStore } from "@/server/store/lock";
import { withUserStore } from "@/server/with-store";
import {
  AgentError,
  askModel,
  type ChatMessage,
  type ToolResult,
} from "./client";
import { claimsAnswer, type LastExchange } from "./confirmation";
import { addMessage } from "./messages";
import { checkNames, type Catalog } from "./names";
import { buildSystemPrompt } from "./prompt";
import { findReminder, type Reminder } from "./reminder";
import {
  clearAnswer,
  runTool,
  toolDefinitions,
  toolName,
  type ToolContext,
} from "./tools";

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
/** After it, the answer that set the mark was lost, for example in a deploy. */
const BUSY_MS = 30_000;
const HISTORY = 20;
const MINUTE = 60_000;
const LIMITS = [
  { max: 10, windowMs: MINUTE },
  { max: 100, windowMs: 24 * 60 * MINUTE },
];
/** The tools that change the schedule. */
const CHANGES = new Set(["agendar", "responder_confirmacao"]);
const [fitsMessage] = maxLength(2000);

type HistoryItem = { author: MessageAuthor; body: string };
type Started = {
  store: { name: string; segment: string };
  clientId: string;
  state: ConversationState;
  history: HistoryItem[];
  reminder: Reminder | null;
};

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
    const conversation = await tx.conversation.findFirst({
      where: { id: conversationId, storeId },
      select: { clientId: true, state: true, agentBusySince: true },
    });
    if (!conversation) return "NOT_FOUND";
    const { clientId, state, agentBusySince } = conversation;

    const answers = state === "agent";
    const busyFor = now.getTime() - (agentBusySince?.getTime() ?? -Infinity);
    if (answers && busyFor < BUSY_MS) return "BUSY";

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
    const reminder = await findReminder(tx, storeId, clientId, now);
    return { store, clientId, state, history: newest.reverse(), reminder };
  });
}

/**
 * Saves the answer, unless the reception took the conversation or another
 * answer started in the meantime. Returns the state after it.
 */
async function finish(
  userId: string,
  conversationId: string,
  answer: { reply: string; handoff?: HandoffReason },
  startedAt: Date,
  at: Date,
): Promise<{ saved: boolean; state: ConversationState } | null> {
  return withUserStore(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const conversation = await tx.conversation.findFirst({
      where: { id: conversationId, storeId },
      select: { state: true, agentBusySince: true },
    });
    if (!conversation) return null;
    const { state, agentBusySince } = conversation;
    if (agentBusySince?.getTime() !== startedAt.getTime()) {
      return { saved: false, state };
    }
    if (state !== "agent") {
      await tx.conversation.update({
        where: { id: conversationId },
        data: { agentBusySince: null },
      });
      return { saved: false, state };
    }

    const { reply, handoff } = answer;
    const lastMessageAt = await addMessage(
      tx,
      { storeId, conversationId, author: "agent", body: reply },
      at,
    );
    await tx.conversation.update({
      where: { id: conversationId },
      data: {
        lastMessageAt,
        agentBusySince: null,
        ...(handoff && { state: "needs_reception", handoffReason: handoff }),
      },
    });
    return { saved: true, state: handoff ? "needs_reception" : "agent" };
  });
}

async function isWithAgent(userId: string, conversationId: string) {
  return withUserStore(userId, async (tx, storeId) => {
    const conversation = await tx.conversation.findFirst({
      where: { id: conversationId, storeId },
      select: { state: true },
    });
    return conversation?.state === "agent";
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
  /** What changed in the schedule. */
  change?: string;
  handoff?: HandoffReason;
};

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
  if (!reminder || turn.change) return text;
  const status = clearAnswer(context);
  if (status) {
    const tool = "responder_confirmacao";
    const outcome = await runTool(context, tool, { status });
    turn.actions.push({ tool, ok: outcome.ok });
    // The reception changed something in the meantime.
    if (!outcome.ok) throw new AgentError("interrupted");
    turn.change = outcome.change;
    turn.handoff ??= outcome.handoff;
    return `${turn.change}.`;
  }
  return claimsAnswer(text) ? `Posso confirmar ${reminder.summary}?` : text;
}

/** Fills `turn` as it goes, so that a failure does not lose what was done. */
async function converse(
  turn: Turn,
  context: ToolContext,
  { store, history }: Started,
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
      return settleReminder(turn, context, answer);
    }
    // The client would get no answer about what these tools did.
    const isLast = round === MAX_ROUNDS;
    if (isLast && !toolUses.some(({ name }) => name === "passar_recepcao")) {
      break;
    }

    const results: ToolResult[] = [];
    for (const { id, name, input } of toolUses) {
      signal.throwIfAborted();
      const isBooking = name === "agendar";
      if (
        isBooking &&
        !(await isWithAgent(context.userId, context.conversationId))
      ) {
        throw new AgentError("interrupted");
      }
      const outcome =
        turn.change && CHANGES.has(name)
          ? { ok: false, content: '{"erro":"Só uma mudança por mensagem."}' }
          : await runTool(context, name, input);
      turn.actions.push({ tool: toolName(name), ok: outcome.ok });
      if ("change" in outcome) turn.change = outcome.change;
      if ("handoff" in outcome) turn.handoff ??= outcome.handoff;
      results.push({
        type: "tool_result",
        tool_use_id: id,
        content: outcome.content,
        is_error: !outcome.ok,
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

  const clock = performance.now();
  const started = await start(userId, conversationId, message.data, now);
  if (typeof started === "string") return { ok: false, error: started };
  if (started.state !== "agent") {
    return { ok: true, reply: "", actions: [], handedOff: true };
  }

  const turn: Turn = { actions: [] };
  let reply = "";
  try {
    const { clientId, history, reminder } = started;
    const exchange = lastExchange(history);
    const context = {
      userId,
      clientId,
      conversationId,
      exchange,
      reminder,
      now,
    };
    reply = await converse(turn, context, started);
  } catch (error) {
    console.error(`Agent failed: ${codeOf(error)}`);
    turn.handoff ??= "unknown";
    turn.actions.push({ tool: "passar_recepcao", ok: true });
  }
  if (turn.handoff) {
    const { t } = getTerms(started.store.segment);
    const isHealth = turn.handoff === "health";
    const transfer = t(isHealth ? "transferencia_saude" : "transferencia");
    reply = turn.change ? `${turn.change}. ${transfer}` : transfer;
  }

  const at = new Date(now.getTime() + performance.now() - clock);
  const answer = { reply, handoff: turn.handoff };
  const end = await finish(userId, conversationId, answer, now, at);
  if (!end) return { ok: false, error: "NOT_FOUND" };
  return {
    ok: true,
    reply: end.saved ? reply : "",
    actions: turn.actions,
    handedOff: end.state !== "agent",
  };
}
