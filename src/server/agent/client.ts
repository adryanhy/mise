import "server-only";
import { z } from "zod";
import { getEnv } from "@/lib/env";

const ENDPOINT = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";
const MAX_TOKENS = 600;

/** `code` goes to the log, so it never carries text from the conversation. */
export class AgentError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "AgentError";
  }
}

// Loose: the API can add fields and block types. What goes back to the API in
// the next round must be exactly what came.
const blockSchema = z.looseObject({ type: z.string() });
const responseSchema = z.object({
  content: z.array(blockSchema),
  stop_reason: z.string(),
});
const errorSchema = z.object({
  error: z.object({ type: z.string().regex(/^[a-z_]{1,40}$/) }),
});
const textSchema = z.object({ type: z.literal("text"), text: z.string() });
const toolUseSchema = z.object({
  type: z.literal("tool_use"),
  id: z.string(),
  name: z.string(),
  input: z.unknown(),
});

type Block = z.infer<typeof blockSchema>;
export type ToolUse = z.infer<typeof toolUseSchema>;
export type ToolResult = {
  type: "tool_result";
  tool_use_id: string;
  content: string;
  is_error: boolean;
};
export type ChatMessage =
  | { role: "user"; content: string | ToolResult[] }
  | { role: "assistant"; content: string | Block[] };

export type ToolDefinition = {
  name: string;
  description: string;
  strict: true;
  input_schema: Record<string, unknown>;
};

export type ModelAnswer = {
  content: Block[];
  /** Empty when the answer is final. */
  toolUses: ToolUse[];
  text: string;
};

const parseAll = <T>(schema: z.ZodType<T>, blocks: Block[]): T[] =>
  blocks.flatMap((block) => {
    const result = schema.safeParse(block);
    return result.success ? [result.data] : [];
  });

/** One call to the model. Every failure throws, also a cut or refused answer. */
export async function askModel(
  request: { system: string; tools: ToolDefinition[]; messages: ChatMessage[] },
  signal: AbortSignal,
): Promise<ModelAnswer> {
  const { ANTHROPIC_API_KEY, AI_MODEL } = getEnv();
  if (!ANTHROPIC_API_KEY) throw new AgentError("missing_key");

  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": API_VERSION,
    },
    body: JSON.stringify({
      model: AI_MODEL,
      max_tokens: MAX_TOKENS,
      // Thinking counts in max_tokens and in the time that the client waits.
      thinking: { type: "disabled" },
      output_config: { effort: "low" },
      ...request,
    }),
    cache: "no-store",
    // The key must never follow a redirect to another address.
    redirect: "error",
    signal,
  });
  if (!response.ok) {
    const body = errorSchema.safeParse(await response.json().catch(() => null));
    const type = body.success ? body.data.error.type : "unknown";
    throw new AgentError(`http_${response.status}_${type}`);
  }

  const parsed = responseSchema.safeParse(await response.json());
  if (!parsed.success) throw new AgentError("invalid_response");
  const { content, stop_reason } = parsed.data;

  const text = parseAll(textSchema, content)
    .map((block) => block.text)
    .join("")
    .trim();
  switch (stop_reason) {
    case "tool_use": {
      const toolUses = parseAll(toolUseSchema, content);
      if (!toolUses.length) throw new AgentError("invalid_response");
      return { content, text, toolUses };
    }
    case "end_turn":
      if (!text) throw new AgentError("empty_answer");
      return { content, text, toolUses: [] };
    default:
      // A cut call to a tool must not run, and a cut text must not be sent.
      throw new AgentError(
        /^[a-z_]{1,40}$/.test(stop_reason) ? stop_reason : "unknown_stop",
      );
  }
}
