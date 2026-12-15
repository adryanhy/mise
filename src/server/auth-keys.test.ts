import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MINUTE = 60_000;
const key = (kid: string, alg = "ES256") => ({
  kty: "EC",
  crv: "P-256",
  alg,
  kid,
  key_ops: ["verify"],
});

const fetchKeys = vi.fn<typeof fetch>();
let getAuthKeys: typeof import("./auth-keys").getAuthKeys;

function answer(...keys: object[]) {
  fetchKeys.mockImplementation(async () => Response.json({ keys }));
}

const kids = async () => (await getAuthKeys())?.map(({ kid }) => kid) ?? null;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("DATABASE_URL", "postgresql://user:pass@127.0.0.1/db");
  vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:55421");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_example");
  vi.stubGlobal("fetch", fetchKeys.mockReset());
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.resetModules();
  ({ getAuthKeys } = await import("./auth-keys"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("getAuthKeys", () => {
  it("loads the list again only after 10 minutes", async () => {
    answer(key("a"));
    expect(await kids()).toEqual(["a"]);
    answer(key("b"));

    vi.advanceTimersByTime(10 * MINUTE - 1);
    expect(await kids()).toEqual(["a"]);
    expect(fetchKeys).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(await kids()).toEqual(["b"]);
    expect(fetchKeys).toHaveBeenCalledTimes(2);
    expect(String(fetchKeys.mock.calls[0]?.[0])).toBe(
      "http://127.0.0.1:55421/auth/v1/.well-known/jwks.json",
    );
  });

  it("shares one request between simultaneous calls", async () => {
    answer(key("a"));

    const lists = await Promise.all(Array.from({ length: 50 }, kids));

    expect(lists.every((list) => list?.[0] === "a")).toBe(true);
    expect(fetchKeys).toHaveBeenCalledTimes(1);
  });

  it("waits 1 minute after a failure and then recovers", async () => {
    fetchKeys.mockRejectedValue(new Error("offline"));
    expect(await kids()).toBeNull();
    answer(key("a"));

    vi.advanceTimersByTime(MINUTE - 1);
    expect(await kids()).toBeNull();
    expect(fetchKeys).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(await kids()).toEqual(["a"]);
  });

  it("keeps the previous list for up to 1 hour", async () => {
    answer(key("a"));
    await kids();
    fetchKeys.mockRejectedValue(new Error("offline"));

    vi.advanceTimersByTime(60 * MINUTE - 1);
    expect(await kids()).toEqual(["a"]);
    vi.advanceTimersByTime(1);
    expect(await kids()).toBeNull();
  });

  it("gives up after 3 seconds", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    answer(key("a"));
    await kids();

    expect(timeout).toHaveBeenCalledWith(3_000);
    expect(fetchKeys.mock.calls[0]?.[1]?.signal).toBe(
      timeout.mock.results[0]?.value,
    );
  });

  it("uses only ES256 keys", async () => {
    answer(key("other", "RS256"), { kty: "RSA", kid: "rsa" }, key("a"));

    expect(await kids()).toEqual(["a"]);
  });

  it.each([
    ["an error", () => new Response("busy", { status: 500 })],
    ["an empty list", () => Response.json({ keys: [] })],
    ["another format", () => Response.json([])],
    ["text", () => new Response("<html>")],
  ])("treats %s as a failure", async (_name, response) => {
    fetchKeys.mockImplementation(async () => response());

    expect(await kids()).toBeNull();
    expect(console.error).toHaveBeenCalledOnce();
  });
});
