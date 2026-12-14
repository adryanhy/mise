import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionCookieOptions } from "./supabase";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sessionCookieOptions", () => {
  it.each([
    ["development", false],
    ["production", true],
    ["", true],
  ])("with NODE_ENV %j has secure %s", (mode, secure) => {
    vi.stubEnv("NODE_ENV", mode);

    expect(sessionCookieOptions()).toEqual({
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure,
    });
  });
});
