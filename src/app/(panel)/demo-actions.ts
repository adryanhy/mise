"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/server/auth";
import { resetStore, type ResetDemoResult } from "@/server/demo/reset";

/** Takes nothing from the browser: the session decides the store. */
export async function resetDemo(): Promise<ResetDemoResult> {
  const { id } = await requireUser();
  const result = await resetStore(id);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
