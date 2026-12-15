import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  type AuthError,
} from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSessionUser, requireUser } from "./auth";

const getUser = vi.hoisted(() => vi.fn());
vi.mock("./supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./supabase")>()),
  createAuthClient: () => ({ auth: { getUser } }),
}));
vi.mock("next/headers", () => ({ cookies: async () => new Map() }));

function answer(error: AuthError | null, user: { id: string } | null = null) {
  getUser.mockResolvedValue({ data: { user }, error });
}

beforeEach(() => {
  getUser.mockReset();
});

describe("getSessionUser", () => {
  it("returns only the id that the Auth server confirmed", async () => {
    answer(null, { id: "user-1", email: "a@example.com" } as { id: string });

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
