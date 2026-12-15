"use server";

import { redirect } from "next/navigation";
import { createSessionClient, deleteSessionCookies } from "@/server/auth";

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
  await deleteSessionCookies();
  redirect("/login");
}
