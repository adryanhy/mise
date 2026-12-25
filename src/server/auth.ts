import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { authorNameSchema } from "@/lib/validation/panel";
import {
  createAuthClient,
  isRefusal,
  sessionCookieName,
  sessionCookieOptions,
} from "./supabase";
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
 * Deletes the session of this browser, in actions and routes. It uses fixed
 * names, because the proxy may have hidden the cookies from here.
 */
export async function deleteSessionCookies() {
  const cookieStore = await cookies();
  const name = sessionCookieName();
  const parts = Array.from({ length: 10 }, (_, part) => `${name}.${part}`);
  const options = { ...sessionCookieOptions(), expires: new Date(0) };
  for (const item of [name, ...parts]) cookieStore.set(item, "", options);
}

/**
 * The answer of the Auth server, or null when signed out. It asks the Auth server instead of only checking
 * the token signature, because a token stays valid after its session ends.
 */
const readUser = cache(async () => {
  const supabase = await createSessionClient();
  const { data, error } = await supabase.auth.getUser();
  if (data.user) return data.user;

  // Only a refused session means "signed out". With the Auth server out of
  // reach there is no answer, and the request fails.
  if (error && isRefusal(error)) return null;
  const reason = error?.code ?? error?.status ?? 0;
  throw new Error(`The session could not be checked (${reason})`);
});

export async function getSessionUser(): Promise<SessionUser | null> {
  const user = await readUser();
  return user && { id: user.id };
}

/**
 * Like `requireUser`, with the name to sign the messages of the reception. Only
 * the name of the profile: the e-mail is personal and never goes to a message.
 */
export async function requireAuthor(): Promise<SessionUser & { name: string }> {
  const user = (await readUser()) ?? redirect("/login");
  const name = authorNameSchema.safeParse(user.user_metadata?.name);
  return { id: user.id, name: name.data ?? "Recepção" };
}

/**
 * Call it in every page, action and route of the panel. The layout and the
 * proxy do not protect them. It is the only source of the id for withUserStore.
 */
export async function requireUser(): Promise<SessionUser> {
  return (await getSessionUser()) ?? redirect("/login");
}

type CurrentStore = { name: string; segment: string; isDemo: boolean };

/** The store of the signed-in user, or null when access is not granted yet. */
export const getCurrentStore = cache(async (): Promise<CurrentStore | null> => {
  const user = await requireUser();
  try {
    return await withUserStore(user.id, (tx, storeId) =>
      tx.store.findUniqueOrThrow({
        where: { id: storeId },
        select: { name: true, segment: true, isDemo: true },
      }),
    );
  } catch (error) {
    if (error instanceof StoreAccessError) return null;
    throw error;
  }
});
