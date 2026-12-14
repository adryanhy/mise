import "server-only";
import type { z } from "zod";
import {
  storeSettingsSchema,
  type StoreSettings,
} from "@/lib/validation/store-settings";
import { withUserStore } from "@/server/with-store";

/** A new store has no Pix key and no cancellation policy yet. */
export type CurrentStoreSettings = {
  [Field in keyof StoreSettings]: Field extends
    "pixKeyType" | "pixKey" | "cancellationPolicy"
    ? StoreSettings[Field] | null
    : StoreSettings[Field];
};

export type UpdateStoreSettingsResult =
  | { ok: true; updatedAt: string }
  /** The settings changed after the user read them. */
  | { ok: false; reason: "CONFLICT" }
  | {
      ok: false;
      reason: "INVALID";
      issues: { path: PropertyKey[]; message: string }[];
    };

/** `userId` always comes from `requireUser`. */
export async function getStoreSettings(
  userId: string,
): Promise<CurrentStoreSettings> {
  const { updatedAt, ...settings } = await withUserStore(
    userId,
    (tx, storeId) =>
      tx.store.findUniqueOrThrow({
        where: { id: storeId },
        select: {
          name: true,
          pixKeyType: true,
          pixKey: true,
          depositBps: true,
          deliveryFeeCents: true,
          cancellationPolicy: true,
          updatedAt: true,
        },
      }),
  );
  return { ...settings, updatedAt: updatedAt.toISOString() };
}

/** `userId` always comes from `requireUser`. */
export async function updateStoreSettings(
  userId: string,
  input: z.input<typeof storeSettingsSchema>,
): Promise<UpdateStoreSettingsResult> {
  const parsed = storeSettingsSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(({ path, message }) => ({
      path,
      message,
    }));
    return { ok: false, reason: "INVALID", issues };
  }

  const { updatedAt, ...data } = parsed.data;
  const seen = new Date(updatedAt);
  // Later than the version that the user saw, even with the clock behind.
  const next = new Date(Math.max(Date.now(), seen.getTime() + 1));

  const { count } = await withUserStore(userId, (tx, storeId) =>
    tx.store
      .updateMany({
        where: { id: storeId, updatedAt: seen },
        data: { ...data, updatedAt: next },
      })
      .catch((error: unknown) => {
        // The message and the cause of a database error can have the Pix key.
        const { code } = error as { code?: unknown };
        throw new Error(
          `The store settings could not be saved (${String(code ?? "unknown")})`,
        );
      }),
  );
  return count > 0
    ? { ok: true, updatedAt: next.toISOString() }
    : { ok: false, reason: "CONFLICT" };
}
