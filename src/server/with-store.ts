import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { getDb } from "./db";

export type Tx = Prisma.TransactionClient;

export class StoreAccessError extends Error {
  constructor() {
    super("The user has no store");
    this.name = "StoreAccessError";
  }
}

/**
 * The only way to reach store data. Row level security limits every query in
 * `fn` to the store of the user. The settings are local to the transaction, so
 * the connection goes back to the pool without any context.
 */
export async function withUserStore<T>(
  userId: string,
  fn: (tx: Tx, storeId: string) => Promise<T>,
): Promise<T> {
  return getDb().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
    const member = await tx.storeMember.findUnique({
      where: { userId },
      select: { storeId: true },
    });
    if (!member) throw new StoreAccessError();

    await tx.$queryRaw`SELECT set_config('app.store_id', ${member.storeId}, true)`;
    return fn(tx, member.storeId);
  });
}
