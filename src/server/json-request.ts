import "server-only";
import { getEnv } from "@/lib/env";

const MAX_BODY_BYTES = 4 * 1024;

export function jsonAnswer(status: number, body: object) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export function invalidRequest() {
  return jsonAnswer(400, { ok: false, reason: "invalid_request" });
}

/** Counts the bytes that arrive, because Content-Length can lie or be absent. */
async function readText(request: Request): Promise<string | null> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/**
 * Reads the JSON that a form of this site sent to `path`, or gives the refusal
 * to answer with. Use it in every public route that receives data. The origin
 * check stops other sites, and not a script, which can send any header.
 */
export async function readJsonRequest(
  request: Request,
  path: string,
): Promise<{ body: unknown } | { refusal: Response }> {
  // The limit of attempts counts this exact address. No other may work.
  if (new URL(request.url).pathname !== path) {
    return { refusal: jsonAnswer(404, { ok: false, reason: "not_found" }) };
  }
  // Never compare with Host: the visitor chooses it too.
  if (request.headers.get("origin") !== getEnv().APP_URL) {
    return {
      refusal: jsonAnswer(403, { ok: false, reason: "forbidden_origin" }),
    };
  }
  const [type = ""] = (request.headers.get("content-type") ?? "").split(";");
  if (type.trim().toLowerCase() !== "application/json") {
    return { refusal: invalidRequest() };
  }
  try {
    const text = await readText(request);
    return text === null
      ? { refusal: invalidRequest() }
      : { body: JSON.parse(text) };
  } catch {
    return { refusal: invalidRequest() };
  }
}
