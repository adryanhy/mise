import "server-only";
import { getEnv } from "@/lib/env";
import { getTerms } from "@/lib/terms";
import { clientMessageSchema } from "@/lib/validation/client-message";
import { idSchema } from "@/lib/validation/panel";
import { runAgent, type RunAgentResult } from "@/server/agent/run";
import { isBusy } from "@/server/agent/turn";
import { readMessages } from "@/server/panel/conversations";
import { lockStore } from "@/server/store/lock";
import { withUserStore, type Tx } from "@/server/with-store";
import { forgetOldTalk } from "./cleanup";

/** At the same time. The cleanup and the reset make room for others. */
const MAX_CLIENTS = 30;
/** After the phones of the example. All of them are fictitious. */
const FIRST_PHONE = 11;

export type SendAsClientResult =
  | { ok: true; conversationId: string; reply: string; handedOff: boolean }
  | {
      ok: false;
      error:
        | Extract<RunAgentResult, { ok: false }>["error"]
        /** Not a demo store, or `DEMO_MODE` is off. */
        | "DISABLED";
    };

export type ClientView = {
  /** The answers of the reception look like the ones of the agent. */
  messages: {
    id: string;
    from: "client" | "business";
    body: string;
    createdAt: string;
  }[];
  agentBusy: boolean;
};

const DISABLED = { ok: false, error: "DISABLED" } as const;

/** The segment of a demo store, or null when the simulation is not allowed. */
async function demoSegment(tx: Tx, storeId: string): Promise<string | null> {
  if (!getEnv().DEMO_MODE) return null;
  const store = await tx.store.findUnique({
    where: { id: storeId, isDemo: true },
    select: { segment: true },
  });
  return store && store.segment;
}

/** Null when there are too many already. */
async function startConversation(
  tx: Tx,
  storeId: string,
  segment: string,
  now: Date,
): Promise<string | null> {
  // So that the clients of the days before do not count for the limit.
  await forgetOldTalk(tx, storeId, now);
  const prefix = getTerms(segment).t("cliente_demo");
  const existing = await tx.client.findMany({
    where: { storeId, name: { startsWith: prefix } },
    select: { name: true },
  });
  const names = new Set(existing.map(({ name }) => name));
  // The first free one: the cleanup can erase number 1 and keep number 2.
  let number = 1;
  const name = () => (number === 1 ? prefix : `${prefix} ${number}`);
  while (names.has(name())) number++;
  if (number > MAX_CLIENTS) return null;
  const phone = `(11) 90000-${String(FIRST_PHONE + number - 1).padStart(4, "0")}`;
  const { id: clientId } = await tx.client.create({
    data: { storeId, name: name(), phone },
    select: { id: true },
  });
  const { id } = await tx.conversation.create({
    data: { storeId, clientId, lastMessageAt: now },
    select: { id: true },
  });
  return id;
}

/**
 * Writes as the client of the simulation, and waits for the answer. Without a
 * conversation, it creates a client with a fictitious name and phone. `userId`
 * always comes from `requireUser`.
 */
export async function sendAsClient(
  userId: string,
  conversationId: unknown,
  text: unknown,
  now: Date = new Date(),
): Promise<SendAsClientResult> {
  // Before creating anything.
  const message = clientMessageSchema.safeParse(text);
  if (!message.success) return { ok: false, error: "INVALID" };
  const given = idSchema.nullable().safeParse(conversationId);
  if (!given.success) return { ok: false, error: "NOT_FOUND" };

  const id = await withUserStore(userId, async (tx, storeId) => {
    if (given.data === null) await lockStore(tx, storeId);
    const segment = await demoSegment(tx, storeId);
    if (segment === null) return DISABLED;
    return (
      given.data ??
      (await startConversation(tx, storeId, segment, now)) ??
      ({ ok: false, error: "LIMIT" } as const)
    );
  });
  if (typeof id !== "string") return id;

  const result = await runAgent(userId, id, message.data, now);
  if (!result.ok) return result;
  const { reply, handedOff } = result;
  return { ok: true, conversationId: id, reply, handedOff };
}

/** What the client sees: no names of the reception and no events of the panel. */
export async function getClientView(
  userId: string,
  conversationId: unknown,
  now: Date = new Date(),
): Promise<
  | { ok: true; view: ClientView }
  | { ok: false; error: "DISABLED" | "NOT_FOUND" }
> {
  const id = idSchema.safeParse(conversationId);
  if (!id.success) return { ok: false, error: "NOT_FOUND" };
  return withUserStore(userId, async (tx, storeId) => {
    if ((await demoSegment(tx, storeId)) === null) return DISABLED;
    const conversation = await tx.conversation.findFirst({
      where: { id: id.data, storeId },
      select: { state: true, agentBusySince: true },
    });
    if (!conversation) return { ok: false, error: "NOT_FOUND" } as const;
    const messages = await readMessages(tx, storeId, id.data);
    return {
      ok: true as const,
      view: {
        messages: messages
          .filter(({ author }) => author !== "system")
          .map(({ id, author, body, createdAt }) => ({
            id,
            from: author === "client" ? "client" : "business",
            body,
            createdAt,
          })),
        agentBusy: isBusy(conversation, now),
      },
    };
  });
}
