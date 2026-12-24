import "server-only";
import type {
  ConversationState,
  HandoffReason,
} from "@/generated/prisma/client";
import { getTerms } from "@/lib/terms";
import type { Tx } from "@/server/with-store";
import { addMessage } from "./messages";

/** After it, the answer that set the mark was lost, for example in a deploy. */
const BUSY_MS = 30_000;

export function isBusy(
  { state, agentBusySince }: Pick<TurnRow, "state" | "agentBusySince">,
  now: Date,
): boolean {
  const since = agentBusySince?.getTime() ?? -Infinity;
  return state === "agent" && now.getTime() - since < BUSY_MS;
}

type TurnRow = { state: ConversationState; agentBusySince: Date | null };

/** One answer of the agent. `startedAt` is its mark in the conversation. */
export type TurnId = { conversationId: string; startedAt: Date };

/** The text about a change in the schedule, a handoff, or both. */
export function serverReply(
  segment: string,
  { change, handoff }: { change?: string; handoff?: HandoffReason },
): string {
  const { t } = getTerms(segment);
  const parts = [
    change && `${change}.`,
    handoff &&
      t(handoff === "health" ? "transferencia_saude" : "transferencia"),
  ];
  return parts.filter(Boolean).join(" ");
}

/**
 * Reads the conversation, with the lock of the store. `isOpen` is false after the
 * reception took it or another answer started: this one must write nothing.
 */
export async function readTurn(
  tx: Tx,
  storeId: string,
  { conversationId, startedAt }: TurnId,
): Promise<{
  state: ConversationState;
  isOwn: boolean;
  isOpen: boolean;
} | null> {
  const conversation = await tx.conversation.findFirst({
    where: { id: conversationId, storeId },
    select: { state: true, agentBusySince: true },
  });
  if (!conversation) return null;
  const { state, agentBusySince } = conversation;
  const isOwn = agentBusySince?.getTime() === startedAt.getTime();
  return { state, isOwn, isOpen: isOwn && state === "agent" };
}

/** Writes the answer and ends the turn. Only while it is open. */
export async function saveAnswer(
  tx: Tx,
  storeId: string,
  { conversationId }: TurnId,
  { reply, handoff }: { reply: string; handoff?: HandoffReason },
  at: Date,
): Promise<void> {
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
}
