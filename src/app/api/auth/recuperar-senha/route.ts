import { after } from "next/server";
import { z } from "zod";
import {
  invalidRequest,
  jsonAnswer,
  readJsonRequest,
} from "@/server/json-request";
import { createTemporaryClient } from "@/server/supabase";

const requestSchema = z.object({ email: z.string().trim().min(1).max(254) });

async function sendLink(email: string) {
  try {
    const { auth } = createTemporaryClient();
    const { error } = await auth.resetPasswordForEmail(email);
    // The code has no personal data.
    if (error) {
      console.error(`Password link not sent: ${error.code ?? error.name}`);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.name : "unknown";
    console.error(`Password link not sent: ${reason}`);
  }
}

/**
 * The answer comes before the Auth server is asked: neither its content nor its
 * time can tell whether the account exists.
 */
export async function POST(request: Request) {
  const received = await readJsonRequest(request, "/api/auth/recuperar-senha");
  if ("refusal" in received) return received.refusal;

  const wanted = requestSchema.safeParse(received.body);
  if (!wanted.success) return invalidRequest();

  after(() => sendLink(wanted.data.email));
  return jsonAnswer(200, { ok: true });
}
