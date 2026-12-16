import { afterEach, describe, expect, it, vi } from "vitest";
import { requestRecovery } from "./request-recovery";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requestRecovery", () => {
  it("sends JSON to the exact address", async () => {
    const fetch = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetch);

    expect(await requestRecovery("a@example.com")).toBe(true);
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/auth/recuperar-senha", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "a@example.com" }),
    });
  });

  it.each([400, 403, 429, 503])("fails with the status %s", async (status) => {
    vi.stubGlobal("fetch", async () => new Response("<html>", { status }));

    expect(await requestRecovery("a@example.com")).toBe(false);
  });

  it("fails without a network", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));

    expect(await requestRecovery("a@example.com")).toBe(false);
  });
});
