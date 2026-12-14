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

/** The connection role would bypass row level security. */
export class UnsafeDatabaseRoleError extends Error {
  constructor() {
    super("The database role must be app_runtime, without elevated attributes");
    this.name = "UnsafeDatabaseRoleError";
  }
}

type RoleRow = { role: string; rolsuper: boolean; rolbypassrls: boolean };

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
    // Checked in the database on every transaction: the user name in the URL can
    // differ behind a pooler, and a cached result could be about another role.
    const [role] = await tx.$queryRaw<RoleRow[]>`
      SELECT set_config('app.user_id', ${userId}, true),
             rolname::text AS role, rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname = current_user
    `;
    if (role?.role !== "app_runtime" || role.rolsuper || role.rolbypassrls) {
      throw new UnsafeDatabaseRoleError();
    }

    const member = await tx.storeMember.findUnique({
      where: { userId },
      select: { storeId: true },
    });
    if (!member) throw new StoreAccessError();

    await tx.$queryRaw`SELECT set_config('app.store_id', ${member.storeId}, true)`;
    return fn(tx, member.storeId);
  });
}
