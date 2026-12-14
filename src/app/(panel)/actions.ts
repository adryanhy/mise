"use server";

import { redirect } from "next/navigation";
import { createSessionClient, requireUser } from "@/server/auth";

/** Ends only the session of this browser. */
export async function signOut() {
  await requireUser();
  const supabase = await createSessionClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) console.error(`Sign-out failed: ${error.code ?? error.name}`);
  redirect("/login");
}
