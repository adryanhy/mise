import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/server/auth";
import * as actions from "../../demo-actions";
import { act } from "./action";

vi.mock("@/server/auth", () => ({ requireUser: vi.fn() }));
vi.mock("../../demo-actions");
const env = vi.hoisted(() => ({ DEMO_MODE: true }));
vi.mock("@/lib/env", () => ({ getEnv: () => env }));

function formOf(fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return form;
}
/** Where the page goes after the action. */
async function resultOf(fields: Record<string, string>) {
  const error = await act(formOf(fields)).catch((cause: unknown) => cause);
  const [, , url = ""] = (error as { digest: string }).digest.split(";");
  return new URL(url, "http://localhost").searchParams;
}

beforeEach(() => {
  vi.resetAllMocks();
  env.DEMO_MODE = true;
  vi.mocked(requireUser).mockResolvedValue({ id: "session-user" });
});

describe("the forms of /demo/tecnico", () => {
  it("ask for the login first", async () => {
    vi.mocked(requireUser).mockRejectedValue(new Error("refused"));
    await expect(act(formOf({ acao: "recomecar" }))).rejects.toThrow("refused");
    expect(actions.resetDemo).not.toHaveBeenCalled();
  });

  it("do not exist without DEMO_MODE", async () => {
    env.DEMO_MODE = false;
    await expect(
      act(formOf({ acao: "assumir", conversa: "c" })),
    ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(actions.takeOver).not.toHaveBeenCalled();
  });

  it("open the conversation that the message created", async () => {
    vi.mocked(actions.sendAsClient).mockResolvedValue({
      ok: true,
      conversationId: "new",
      reply: "",
      handedOff: false,
    });
    const query = await resultOf({
      acao: "cliente",
      conversa: "",
      texto: "Oi",
    });
    expect(actions.sendAsClient).toHaveBeenCalledWith(null, "Oi");
    expect(query.get("conversa")).toBe("new");
    expect(query.get("resultado")).toBe("OK");
  });

  it("show the code of the error", async () => {
    vi.mocked(actions.markMissed).mockResolvedValue({
      ok: false,
      error: "NOT_ALLOWED",
    });
    const query = await resultOf({ acao: "faltou", id: "a" });
    expect(query.get("resultado")).toBe("NOT_ALLOWED");
    expect((await resultOf({ acao: "outra" })).get("resultado")).toBe(
      "INVALID",
    );
  });
});
