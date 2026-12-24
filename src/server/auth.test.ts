import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  type AuthError,
} from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSessionUser, requireAuthor, requireUser } from "./auth";

const getUser = vi.hoisted(() => vi.fn());
vi.mock("./supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./supabase")>()),
  createAuthClient: () => ({ auth: { getUser } }),
}));
vi.mock("next/headers", () => ({ cookies: async () => new Map() }));

type User = { id: string; email?: string; user_metadata?: unknown };

function answer(error: AuthError | null, user: User | null = null) {
  getUser.mockResolvedValue({ data: { user }, error });
}

beforeEach(() => {
  getUser.mockReset();
});

describe("getSessionUser", () => {
  it("returns only the id that the Auth server confirmed", async () => {
    answer(null, { id: "user-1", email: "a@example.com" });

    expect(await getSessionUser()).toEqual({ id: "user-1" });
  });

  it.each([
    new AuthSessionMissingError(),
    new AuthApiError("invalid", 403, "bad_jwt"),
    new AuthApiError("gone", 403, "session_not_found"),
  ])("means signed out after %o", async (error) => {
    answer(error);

    expect(await getSessionUser()).toBeNull();
    await expect(requireUser()).rejects.toThrow("NEXT_REDIRECT");
  });

  it.each([
    new AuthRetryableFetchError("offline", 0),
    new AuthRetryableFetchError("unavailable", 503),
    new AuthApiError("failure", 500, "unexpected_failure"),
    new AuthApiError("slow down", 429, "over_request_rate_limit"),
    null,
  ])("fails without an answer after %o", async (error) => {
    answer(error);

    await expect(getSessionUser()).rejects.toThrow("could not be checked");
    await expect(requireUser()).rejects.toThrow("could not be checked");
  });
});

describe("requireAuthor", () => {
  const email = "a@example.com";

  it("signs with the name of the profile", async () => {
    const user_metadata = { name: " Ana ", email };
    answer(null, { id: "user-1", email, user_metadata });

    expect(await requireAuthor()).toEqual({ id: "user-1", name: "Ana" });
  });

  it.each([
    undefined,
    {},
    { name: "" },
    { name: 7 },
    { name: "a".repeat(81) },
    { name: "Ana\nassumiu" },
  ])("signs as the reception, never with the e-mail, with %j", async (data) => {
    answer(null, { id: "user-1", email, user_metadata: data });

    expect(await requireAuthor()).toEqual({ id: "user-1", name: "Recepção" });
  });

  it("asks for the login", async () => {
    answer(new AuthSessionMissingError());

    await expect(requireAuthor()).rejects.toThrow("NEXT_REDIRECT");
  });
});
