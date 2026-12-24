import { afterEach, describe, expect, it, vi } from "vitest";
import { requestLogin } from "./request-login";

const WRONG = "E-mail ou senha não conferem. Tente de novo.";
const UNAVAILABLE =
  "Não foi possível entrar agora. Tente de novo em alguns minutos.";
const login = { email: "a@example.com", password: "example", next: "/" };

function answer(respond: () => Response | Promise<Response>) {
  const fetch = vi.fn(async () => respond());
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requestLogin", () => {
  it("sends JSON to the exact address", async () => {
    const fetch = answer(() =>
      Response.json({ ok: true, redirectTo: "/configuracoes" }),
    );

    expect(await requestLogin(login)).toEqual({ redirectTo: "/configuracoes" });
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(login),
    });
  });

  it("never leaves the site", async () => {
    answer(() => Response.json({ redirectTo: "https://example.com" }));

    expect(await requestLogin(login)).toEqual({ redirectTo: "/" });
  });

  it.each([
    [400, WRONG],
    [401, WRONG],
    [403, UNAVAILABLE],
    [404, UNAVAILABLE],
    [429, UNAVAILABLE],
    [500, UNAVAILABLE],
    [503, UNAVAILABLE],
  ])("with the status %s shows %s", async (status, error) => {
    // The limit of attempts answers with a page of its own.
    const response = new Response("<html>limit</html>", { status });
    answer(() => response);

    expect(await requestLogin(login)).toEqual({
      error,
      isRefused: error === WRONG,
    });
    expect(response.bodyUsed).toBe(false);
  });

  it("explains a network failure", async () => {
    answer(() => Promise.reject(new TypeError("offline")));

    expect(await requestLogin(login)).toEqual({
      error: UNAVAILABLE,
      isRefused: false,
    });
  });
});
