import "server-only";
import type { Tx } from "@/server/with-store";

/**
 * Locks the store row until the end of the transaction. Every write that changes
 * what the store can accept takes this lock first, and only then reads.
 */
export async function lockStore(tx: Tx, storeId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM app.store WHERE id = ${storeId}::uuid FOR UPDATE
  `;
  if (rows.length !== 1) throw new Error("The store of the context is missing");
}
