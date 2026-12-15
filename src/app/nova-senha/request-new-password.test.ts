import { afterEach, describe, expect, it, vi } from "vitest";
import { requestNewPassword } from "./request-new-password";

const UNAVAILABLE = {
  ok: false,
  message:
    "Não foi possível trocar a senha agora. Tente de novo em alguns minutos.",
  needsNewLink: false,
};

const send = () => requestNewPassword("code", "example-password");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requestNewPassword", () => {
  it("sends JSON to the exact address", async () => {
    const fetch = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetch);

    expect(await send()).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/auth/nova-senha", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tokenHash: "code", password: "example-password" }),
    });
  });

  it.each([
    [400, "invalid_link", "Este link não vale mais. Peça outro."],
    [
      409,
      "same_password",
      "A nova senha é igual à atual, e o link já foi usado. Peça outro e escolha uma senha diferente.",
    ],
    [
      503,
      "not_changed",
      "Não conseguimos confirmar a troca da senha, e o link já foi usado. Peça outro e tente de novo.",
    ],
    [
      503,
      "sessions_not_ended",
      "Senha alterada, mas não conseguimos encerrar os outros acessos. Eles podem continuar abertos até você trocar a senha de novo. Espere 5 minutos e peça um novo link.",
    ],
  ])("asks for another link with %s %s", async (status, reason, message) => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ ok: false, reason }, { status }),
    );

    expect(await send()).toEqual({ ok: false, message, needsNewLink: true });
  });

  it.each([
    [400, '{"reason":"invalid_request"}'],
    [503, '{"reason":"unavailable"}'],
    [503, '{"reason":"toString"}'],
    [500, "null"],
    [429, "<html>limit</html>"],
  ])("keeps the link with %s %s", async (status, body) => {
    vi.stubGlobal("fetch", async () => new Response(body, { status }));

    expect(await send()).toEqual(UNAVAILABLE);
  });

  it("keeps the link without a network", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("offline")));

    expect(await send()).toEqual(UNAVAILABLE);
  });
});
