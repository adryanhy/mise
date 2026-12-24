import "server-only";
import { lockStore } from "@/server/store/lock";
import type { Tx } from "@/server/with-store";

const KEEP_MS = 24 * 60 * 60_000;

/**
 * Deletes the messages of a demo store after 24 hours: whoever tries the demo can
 * write something personal. Call it before each read of the conversations. A
 * real store keeps everything, which the database also checks.
 */
export async function forgetOldTalk(
  tx: Tx,
  storeId: string,
  now: Date,
): Promise<void> {
  const before = new Date(now.getTime() - KEEP_MS);
  const where = { storeId, createdAt: { lt: before } };
  const store = await tx.store.findUnique({
    where: { id: storeId, isDemo: true },
    select: { id: true },
  });
  if (!store || !(await tx.message.findFirst({ where }))) return;
  await lockStore(tx, storeId);
  await tx.message.deleteMany({ where });
  await tx.conversation.deleteMany({
    where: { storeId, lastMessageAt: { lt: before }, messages: { none: {} } },
  });
}
