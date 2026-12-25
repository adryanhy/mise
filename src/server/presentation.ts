import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { getEnv } from "@/lib/env";
import { getCurrentStore } from "./auth";
import { sessionCookieOptions } from "./supabase";

// The presentation shows the panel next to a simulated client. It is only a
// way to show the screens: every action still checks the login and the store.

const COOKIE = "apresentacao";

/** The same rule as the simulation, which checks it again. */
async function canPresent(): Promise<boolean> {
  const store = await getCurrentStore();
  return Boolean(store?.isDemo) && getEnv().DEMO_MODE;
}

export const isPresenting = cache(
  async () => (await cookies()).has(COOKIE) && (await canPresent()),
);

/** In actions and routes. It ends when the browser closes. */
export async function setPresenting(isOn: boolean) {
  const isAllowed = await canPresent();
  const cookieStore = await cookies();
  const { secure } = sessionCookieOptions();
  const options = {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure,
  } as const;
  if (isOn && isAllowed) cookieStore.set(COOKIE, "1", options);
  else cookieStore.set(COOKIE, "", { ...options, expires: new Date(0) });
}
