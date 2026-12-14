"use server";

import { redirect } from "next/navigation";
import { createSessionClient } from "@/server/auth";

/** Ends only the session of this browser. Without a session it does nothing. */
export async function signOut() {
  const supabase = await createSessionClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) console.error(`Sign-out failed: ${error.code ?? error.name}`);
  redirect("/login");
}
