import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createAuthClient } from "./supabase";
import { StoreAccessError, withUserStore } from "./with-store";

export type SessionUser = { id: string };

export async function createSessionClient() {
  const cookieStore = await cookies();
  return createAuthClient({
    getAll: () => cookieStore.getAll(),
    setAll(cookiesToSet) {
      try {
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, options);
        }
      } catch {
        // Pages cannot write cookies. src/proxy.ts already refreshed them.
      }
    },
  });
}

/**
 * The signed-in user, or null. It asks the Auth server instead of only checking
 * the token signature, because a token stays valid after its session ends.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.auth.getUser();
  if (data.user) return { id: data.user.id };

  // Only a refused session means "signed out". With the Auth server out of
  // reach there is no answer, and the request fails.
  const { status = 0, code } = error ?? {};
  if (status >= 400 && status < 500 && status !== 429) return null;
  throw new Error(`The session could not be checked (${code ?? status})`);
});

/**
 * Call it in every page, action and route of the panel. The layout and the
 * proxy do not protect them. It is the only source of the id for withUserStore.
 */
export async function requireUser(): Promise<SessionUser> {
  return (await getSessionUser()) ?? redirect("/login");
}

/** The store of the signed-in user, or null when access is not granted yet. */
export const getCurrentStore = cache(
  async (): Promise<{ name: string } | null> => {
    const user = await requireUser();
    try {
      return await withUserStore(user.id, (tx, storeId) =>
        tx.store.findUniqueOrThrow({
          where: { id: storeId },
          select: { name: true },
        }),
      );
    } catch (error) {
      if (error instanceof StoreAccessError) return null;
      throw error;
    }
  },
);
