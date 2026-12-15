import { z } from "zod";
import { newPasswordSchema } from "@/lib/validation/password";
import { deleteSessionCookies } from "@/server/auth";
import {
  invalidRequest,
  jsonAnswer,
  readJsonRequest,
} from "@/server/json-request";
import { resetPassword } from "@/server/reset-password";

const resetSchema = z.object({
  tokenHash: z.string().min(1).max(200),
  password: newPasswordSchema,
});

const FAILURE_STATUS = {
  invalid_link: 400,
  same_password: 409,
  not_changed: 503,
  unavailable: 503,
  sessions_not_ended: 503,
};

export async function POST(request: Request) {
  const received = await readJsonRequest(request, "/api/auth/nova-senha");
  if ("refusal" in received) return received.refusal;

  // Before the code is used: a refused password must not cost a new link.
  const reset = resetSchema.safeParse(received.body);
  if (!reset.success) return invalidRequest();

  const { tokenHash, password } = reset.data;
  const result = await resetPassword(tokenHash, password);
  // This browser may have the session of another account.
  if (result === "changed" || result === "sessions_not_ended") {
    await deleteSessionCookies();
  }
  return result === "changed"
    ? jsonAnswer(200, { ok: true })
    : jsonAnswer(FAILURE_STATUS[result], { ok: false, reason: result });
}
