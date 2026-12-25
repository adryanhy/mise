import "server-only";
import { lockStore } from "@/server/store/lock";
import type { Tx } from "@/server/with-store";

const KEEP_MS = 24 * 60 * 60_000;

/**
 * Deletes the messages of a demo store after 24 hours, and the clients left without
 * an appointment and a conversation: whoever tries the demo can write something
 * personal. Call it before writing the talk of the demo, never in a read. When
 * nobody writes, a job of the database applies the same rules every hour, with
 * `app.forget_old_demo_talk()`. A real store keeps everything, which the database
 * also checks. `writingTo` is the conversation that is about to get a message: it
 * stays, only without the old ones. The job does not need it.
 */
export async function forgetOldTalk(
  tx: Tx,
  storeId: string,
  now: Date,
  writingTo?: string,
): Promise<void> {
  const before = new Date(now.getTime() - KEEP_MS);
  const where = { storeId, createdAt: { lt: before } };
  const unused = {
    ...where,
    appointments: { none: {} },
    conversations: { none: {} },
  };
  const store = await tx.store.findUnique({
    where: { id: storeId, isDemo: true },
    select: { id: true },
  });
  if (!store) return;
  const found =
    (await tx.message.findFirst({ where, select: { id: true } })) ??
    (await tx.client.findFirst({ where: unused, select: { id: true } }));
  if (!found) return;
  await lockStore(tx, storeId);
  await tx.message.deleteMany({ where });
  await tx.conversation.deleteMany({
    where: {
      storeId,
      id: { not: writingTo },
      lastMessageAt: { lt: before },
      messages: { none: {} },
    },
  });
  await tx.client.deleteMany({ where: unused });
}
