import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readJsonRequest } from "./json-request";

const PATH = "/api/example";
const SITE = "https://mise.example.com";

beforeEach(() => {
  vi.stubEnv("APP_URL", SITE);
  vi.stubEnv("DATABASE_URL", "postgresql://user:pass@127.0.0.1/db");
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:25421");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_example");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function send({
  path = PATH,
  body = "{}" as BodyInit,
  headers = {} as Record<string, string>,
  without = "",
} = {}) {
  const all = new Headers({
    origin: SITE,
    "content-type": "application/json",
    ...headers,
  });
  if (without) all.delete(without);
  const request = new Request(SITE + path, {
    method: "POST",
    headers: all,
    body,
    duplex: "half",
  } as RequestInit);
  const result = await readJsonRequest(request, PATH);
  if ("body" in result) return { body: result.body, read: request.bodyUsed };

  const { status } = result.refusal;
  expect(result.refusal.headers.get("cache-control")).toBe("private, no-store");
  const { reason } = await result.refusal.json();
  return { status, reason, read: request.bodyUsed };
}

/** A body of `size` bytes, in parts and without a Content-Length. */
function stream(size: number) {
  const bytes = new TextEncoder().encode(JSON.stringify("x".repeat(size - 2)));
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 1000) {
        controller.enqueue(bytes.slice(i, i + 1000));
      }
      controller.close();
    },
  });
}

describe("readJsonRequest", () => {
  it.each(["application/json", "Application/JSON; charset=utf-8"])(
    "reads %s",
    async (type) => {
      const result = await send({
        body: '{"a":"é"}',
        headers: { "content-type": type },
      });

      expect(result.body).toEqual({ a: "é" });
    },
  );

  it.each([
    "/API/example",
    "/api/ex%61mple",
    "/api/example/",
    "//api/example",
    "/api//example",
    "/outra",
  ])("does not answer at %s, even before reading", async (path) => {
    expect(await send({ path })).toEqual({
      status: 404,
      reason: "not_found",
      read: false,
    });
  });

  it.each([
    "null",
    "https://example.com",
    "http://mise.example.com",
    `${SITE}.evil.example`,
    `${SITE}:8443`,
    "",
  ])("refuses the origin %j", async (origin) => {
    // Host proves nothing, because the visitor chooses it.
    const headers = { origin, host: new URL(origin || SITE, SITE).host };

    expect(await send({ headers })).toEqual({
      status: 403,
      reason: "forbidden_origin",
      read: false,
    });
  });

  it("refuses a request without an origin", async () => {
    expect(await send({ without: "origin" })).toMatchObject({ status: 403 });
  });

  it.each([
    "text/plain",
    "application/x-www-form-urlencoded",
    "multipart/form-data; boundary=x",
    "text/plain; application/json",
    "application/jsonp",
  ])("refuses the type %s", async (type) => {
    const headers = { "content-type": type };

    expect(await send({ headers })).toEqual({
      status: 400,
      reason: "invalid_request",
      read: false,
    });
  });

  it("refuses a request without a type", async () => {
    expect(await send({ without: "content-type" })).toMatchObject({
      status: 400,
    });
  });

  it("counts the bytes that arrive, up to 4 KB", async () => {
    expect((await send({ body: stream(4096) })).body).toHaveLength(4094);
    expect(await send({ body: stream(4097) })).toMatchObject({ status: 400 });
    expect(
      await send({ body: stream(9000), headers: { "content-length": "10" } }),
    ).toMatchObject({ status: 400 });
    // The limit is in bytes: each letter here has two.
    const body = JSON.stringify("é".repeat(2048));
    expect(await send({ body })).toMatchObject({ status: 400 });
  });

  it.each(["", "{", "email=a", new Uint8Array([0x22, 0xff, 0x22])])(
    "refuses a broken body (%#)",
    async (body) => {
      expect(await send({ body })).toMatchObject({
        status: 400,
        reason: "invalid_request",
      });
    },
  );
});
