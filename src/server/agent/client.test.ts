import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askModel } from "./client";

const fetchMock = vi.fn<typeof fetch>();
const request = {
  system: "Regras",
  tools: [],
  messages: [{ role: "user" as const, content: "Oi" }],
};
const ask = () => askModel(request, new AbortController().signal);
const answer = (content: object[], stop_reason = "end_turn") =>
  fetchMock.mockResolvedValue(Response.json({ content, stop_reason }));

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  for (const [name, value] of Object.entries({
    APP_URL: "http://localhost:3000",
    DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/db",
    SUPABASE_URL: "http://127.0.0.1:55421",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_example",
    ANTHROPIC_API_KEY: "example-key",
    AI_MODEL: "",
  })) {
    vi.stubEnv(name, value);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("askModel", () => {
  it("sends the request only to the API, with the limits", async () => {
    answer([{ type: "text", text: " Olá! " }]);

    expect(await ask()).toMatchObject({ text: "Olá!", toolUses: [] });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init).toMatchObject({
      method: "POST",
      redirect: "error",
      headers: {
        "x-api-key": "example-key",
        "anthropic-version": "2026-10-21",
      },
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: 600,
      thinking: { type: "disabled" },
      output_config: { effort: "low" },
      ...request,
    });
  });

  it("uses the model of AI_MODEL", async () => {
    vi.stubEnv("AI_MODEL", "claude-sonnet-5-6");
    answer([{ type: "text", text: "Olá!" }]);
    await ask();
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
    expect(body.model).toBe("claude-sonnet-5-6");
  });

  it("returns the calls to tools and keeps every block as it came", async () => {
    const use = { type: "tool_use", id: "t1", name: "agendar", input: {} };
    const content = [
      { type: "new_block", data: 1 },
      { ...use, extra: true },
    ];
    answer(content, "tool_use");
    expect(await ask()).toEqual({ content, text: "", toolUses: [use] });
  });

  it("does not call the API without a key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    await expect(ask()).rejects.toThrow("missing_key");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [[{ type: "text", text: "Meio de fra" }], "max_tokens", "max_tokens"],
    [[{ type: "tool_use", id: "t", name: "x" }], "max_tokens", "max_tokens"],
    [[], "refusal", "refusal"],
    [[{ type: "text", text: "Oi" }], "Texto Novo", "unknown_stop"],
    [[{ type: "text", text: "  " }], "end_turn", "empty_answer"],
    [[{ type: "text", text: "Oi" }], "tool_use", "invalid_response"],
  ])("fails with %j and %s", async (content, stop, code) => {
    answer(content, stop);
    await expect(ask()).rejects.toThrow(code);
  });

  it("fails with a body that is not an answer", async () => {
    fetchMock.mockResolvedValue(Response.json({ hello: 1 }));
    await expect(ask()).rejects.toThrow("invalid_response");
  });

  it.each([
    [402, { error: { type: "billing_error", message: "s3cret" } }],
    [429, { error: { type: "rate_limit_error", message: "s3cret" } }],
    [529, { error: { type: "overloaded_error", message: "s3cret" } }],
  ])("names HTTP %i without the message", async (status, body) => {
    fetchMock.mockResolvedValue(Response.json(body, { status }));
    await expect(ask()).rejects.toThrow(
      new RegExp(`^http_${status}_${body.error.type}$`),
    );
  });

  it.each(["<html>s3cret</html>", '{"error":{"type":"S3cret text"}}'])(
    "names an HTTP error with the body %j",
    async (body) => {
      fetchMock.mockResolvedValue(new Response(body, { status: 500 }));
      await expect(ask()).rejects.toThrow(/^http_500_unknown$/);
    },
  );
});
