import { AuthApiError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionClient } from "@/server/auth";
import { signOut } from "./actions";

const steps = vi.hoisted(() => [] as string[]);
const setCookie = vi.hoisted(() => vi.fn());
vi.mock("@/lib/env", () => ({
  getEnv: () => ({ SUPABASE_URL: "https://project.example.com" }),
}));
vi.mock("@/server/auth", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createSessionClient: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: setCookie }) }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`);
  },
}));

const endSession = vi.fn();
const logged = vi.spyOn(console, "error");

beforeEach(() => {
  vi.clearAllMocks();
  steps.length = 0;
  logged.mockImplementation(() => undefined);
  setCookie.mockImplementation((name: string) => void steps.push(name));
  endSession.mockImplementation(async () => {
    steps.push("end session");
    return { error: null };
  });
  vi.mocked(createSessionClient).mockResolvedValue({
    auth: { signOut: endSession },
  } as unknown as Awaited<ReturnType<typeof createSessionClient>>);
});

/** Every cookie that can hold the session, all of them deleted. */
function expectNoCookies() {
  const name = "sb-project-auth-token";
  const names = [name, ...[..."0123456789"].map((part) => `${name}.${part}`)];
  expect(setCookie.mock.calls.map(([item]) => item)).toEqual(names);
  for (const [, value, options] of setCookie.mock.calls) {
    expect(value).toBe("");
    expect(options).toMatchObject({
      path: "/",
      httpOnly: true,
      expires: new Date(0),
    });
  }
}

describe("signOut", () => {
  it("ends only the session of this browser, then deletes the cookies", async () => {
    await expect(signOut()).rejects.toThrow("redirect /login");

    expect(endSession).toHaveBeenCalledWith({ scope: "local" });
    expect(steps[0]).toBe("end session");
    expectNoCookies();
    expect(logged).not.toHaveBeenCalled();
  });

  it("deletes the cookies when the Auth server answers with an error", async () => {
    const error = new AuthApiError("about a@example.com", 500, "failure");
    endSession.mockResolvedValue({ error });

    await expect(signOut()).rejects.toThrow("redirect /login");
    expectNoCookies();
    expect(logged.mock.calls).toEqual([["Sign-out failed: failure"]]);
  });

  it.each([
    [new TypeError("about a@example.com"), "TypeError"],
    ["about a@example.com", "unknown"],
  ])("deletes the cookies after an exception (%#)", async (thrown, reason) => {
    endSession.mockRejectedValue(thrown);

    await expect(signOut()).rejects.toThrow("redirect /login");
    expectNoCookies();
    expect(logged.mock.calls).toEqual([[`Sign-out failed: ${reason}`]]);
  });

  it("deletes the cookies when there is no client", async () => {
    vi.mocked(createSessionClient).mockRejectedValue(new Error("no client"));

    await expect(signOut()).rejects.toThrow("redirect /login");
    expectNoCookies();
  });
});
