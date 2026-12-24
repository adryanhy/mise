import "server-only";
import type { MessageAuthor } from "@/generated/prisma/client";
import type { Tx } from "@/server/with-store";

/** Saves a message after every other one, whatever the clock says. */
export async function addMessage(
  tx: Tx,
  message: {
    storeId: string;
    conversationId: string;
    author: MessageAuthor;
    /** Only of the reception. */
    authorName?: string;
    body: string;
  },
  at: Date,
): Promise<Date> {
  const { storeId, conversationId } = message;
  const last = await tx.message.findFirst({
    where: { storeId, conversationId },
    select: { createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  const createdAt = new Date(
    Math.max(at.getTime(), (last?.createdAt.getTime() ?? 0) + 1),
  );
  await tx.message.create({
    data: { ...message, createdAt },
    select: { id: true },
  });
  return createdAt;
}
