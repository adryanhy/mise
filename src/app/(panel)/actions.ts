"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSessionClient } from "@/server/auth";
import { sessionCookieName, sessionCookieOptions } from "@/server/supabase";

/** Ends the session on the Auth server, if it can. */
async function endSession() {
  try {
    const supabase = await createSessionClient();
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) console.error(`Sign-out failed: ${error.code ?? error.name}`);
  } catch (error) {
    const reason = error instanceof Error ? error.name : "unknown";
    console.error(`Sign-out failed: ${reason}`);
  }
}

/**
 * Signs out only this browser. It is the only action that does not call
 * requireUser: it only takes access away, and that check would stop it before
 * the cookies are gone when the Auth server or the public keys are unavailable.
 */
export async function signOut() {
  await endSession();

  // By fixed names, because the proxy may have hidden the cookies from here.
  const cookieStore = await cookies();
  const name = sessionCookieName();
  const parts = Array.from({ length: 10 }, (_, part) => `${name}.${part}`);
  const options = { ...sessionCookieOptions(), expires: new Date(0) };
  for (const item of [name, ...parts]) cookieStore.set(item, "", options);

  redirect("/login");
}
