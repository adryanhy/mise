import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionClient, requireUser } from "@/server/auth";
import { signOut } from "./actions";

vi.mock("@/server/auth", () => ({
  createSessionClient: vi.fn(),
  requireUser: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`);
  },
}));

const endSession = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  endSession.mockResolvedValue({ error: null });
  vi.mocked(createSessionClient).mockResolvedValue({
    auth: { signOut: endSession },
  } as unknown as Awaited<ReturnType<typeof createSessionClient>>);
});

describe("signOut", () => {
  it("stops when the login check refuses the request", async () => {
    vi.mocked(requireUser).mockRejectedValue(new Error("refused"));

    await expect(signOut()).rejects.toThrow("refused");
    expect(endSession).not.toHaveBeenCalled();
  });

  it("ends only the session of this browser", async () => {
    vi.mocked(requireUser).mockResolvedValue({ id: "user" });

    await expect(signOut()).rejects.toThrow("redirect /login");
    expect(endSession).toHaveBeenCalledWith({ scope: "local" });
  });
});
