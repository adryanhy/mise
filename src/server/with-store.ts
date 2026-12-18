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

/** The connection role could bypass row level security. */
export class UnsafeDatabaseRoleError extends Error {
  constructor() {
    super("The database role must be app_runtime, without extra privileges");
    this.name = "UnsafeDatabaseRoleError";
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
  options?: { maxWait?: number; timeout?: number },
): Promise<T> {
  return getDb().$transaction(async (tx) => {
    // Checked in the database on every transaction: the user name in the URL can
    // differ behind a pooler, and a cached result could be about another role.
    const [role] = await tx.$queryRaw<{ safe: boolean }[]>`
      SELECT set_config('app.user_id', ${userId}, true),
             rolname = 'app_runtime'
               AND NOT (rolsuper OR rolbypassrls OR rolcreaterole
                        OR rolcreatedb OR rolreplication)
               AND NOT EXISTS (
                 SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid
               )
               -- An owner can turn row level security off. This catalog has the
               -- owner of every object: database, schema, table, function, type.
               AND NOT EXISTS (
                 SELECT 1 FROM pg_shdepend
                 WHERE refclassid = 'pg_authid'::regclass
                   AND refobjid = pg_roles.oid
                   AND deptype = 'o'
                   AND dbid IN (0, (SELECT oid FROM pg_database
                                    WHERE datname = current_database()))
               ) AS safe
      FROM pg_roles
      WHERE rolname = current_user
    `;
    if (!role?.safe) throw new UnsafeDatabaseRoleError();

    const member = await tx.storeMember.findUnique({
      where: { userId },
      select: { storeId: true },
    });
    if (!member) throw new StoreAccessError();

    await tx.$queryRaw`SELECT set_config('app.store_id', ${member.storeId}, true)`;
    return fn(tx, member.storeId);
  }, options);
}

/** For the health check, which has no user. Reads no store data. */
export async function databaseRole(): Promise<string | undefined> {
  const [row] = await getDb().$queryRaw<{ role: string }[]>`
    SELECT current_user AS role`;
  return row?.role;
}
