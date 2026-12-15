import { z } from "zod";
import { internalPath } from "@/lib/internal-path";
import { createSessionClient } from "@/server/auth";
import { getAuthKeys } from "@/server/auth-keys";
import {
  invalidRequest,
  jsonAnswer,
  readJsonRequest,
} from "@/server/json-request";
import { isRefusal } from "@/server/supabase";

const loginSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
  next: z.unknown().optional(),
});

const unavailable = () => jsonAnswer(503, { ok: false, reason: "unavailable" });

export async function POST(request: Request) {
  const received = await readJsonRequest(request, "/api/auth/login");
  if ("refusal" in received) return received.refusal;

  const login = loginSchema.safeParse(received.body);
  if (!login.success) return invalidRequest();
  // Without the keys, the proxy could not accept the new session.
  if (!(await getAuthKeys())) return unavailable();

  const { email, password, next } = login.data;
  const supabase = await createSessionClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (!error) {
    return jsonAnswer(200, { ok: true, redirectTo: internalPath(next) });
  }

  // The code has no personal data.
  if (error.code !== "invalid_credentials") {
    console.error(`Sign-in failed: ${error.code ?? error.name}`);
  }
  return isRefusal(error)
    ? jsonAnswer(401, { ok: false, reason: "invalid_credentials" })
    : unavailable();
}
