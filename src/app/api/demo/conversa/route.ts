import { z } from "zod";
import { getSessionUser } from "@/server/auth";
import { getClientView, sendAsClient } from "@/server/demo/client";
import {
  invalidRequest,
  jsonAnswer,
  readJsonRequest,
} from "@/server/json-request";
import { StoreAccessError } from "@/server/with-store";

// The simulated client of the presentation. These are routes, and not actions,
// because the browser runs the actions of a page one at a time: the panel would
// stop for as long as the agent takes to answer.

/** The answer of the agent takes up to 20 seconds. */
export const maxDuration = 30;

const PATH = "/api/demo/conversa";
const STATUS = {
  INVALID: 400,
  NOT_FOUND: 404,
  DISABLED: 404,
  BUSY: 409,
  LIMIT: 429,
};
const messageSchema = z.object({
  conversationId: z.unknown(),
  text: z.unknown(),
});

/** `run` gets the user of the session, the only one that it can act for. */
async function answer(
  run: (
    userId: string,
  ) => Promise<{ ok: true } | { ok: false; error: keyof typeof STATUS }>,
) {
  const user = await getSessionUser();
  if (!user) return jsonAnswer(401, { ok: false, error: "SIGNED_OUT" });
  try {
    const result = await run(user.id);
    return jsonAnswer(result.ok ? 200 : STATUS[result.error], result);
  } catch (error) {
    if (!(error instanceof StoreAccessError)) throw error;
    return jsonAnswer(STATUS.DISABLED, { ok: false, error: "DISABLED" });
  }
}

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("conversa");
  return answer((userId) => getClientView(userId, id));
}

export async function POST(request: Request) {
  const received = await readJsonRequest(request, PATH);
  if ("refusal" in received) return received.refusal;
  const message = messageSchema.safeParse(received.body);
  if (!message.success) return invalidRequest();

  const { conversationId, text } = message.data;
  return answer(async (userId) => {
    const result = await sendAsClient(userId, conversationId, text);
    // The client reads the answer with GET, and never why it was handed off.
    return result.ok
      ? { ok: true, conversationId: result.conversationId }
      : result;
  });
}
