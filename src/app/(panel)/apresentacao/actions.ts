"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth";
import { setPresenting } from "@/server/presentation";

export async function startPresentation() {
  await requireUser();
  await setPresenting(true);
  redirect("/");
}

export async function endPresentation() {
  await requireUser();
  await setPresenting(false);
  redirect("/clinica");
}
