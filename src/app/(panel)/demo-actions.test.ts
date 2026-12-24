import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/server/auth";
import { resetStore } from "@/server/demo/reset";
import { resetDemo } from "./demo-actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/server/demo/reset", () => ({ resetStore: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireUser).mockResolvedValue({ id: "session-user" });
});

describe("resetDemo", () => {
  it("does nothing without a session", async () => {
    vi.mocked(requireUser).mockRejectedValue(new Error("refused"));

    await expect(resetDemo()).rejects.toThrow("refused");
    expect(resetStore).not.toHaveBeenCalled();
  });

  it("uses only the user of the session", async () => {
    vi.mocked(resetStore).mockResolvedValue({ ok: true });
    // A forged call can send any argument.
    const forged = resetDemo as (...args: unknown[]) => Promise<unknown>;

    expect(await forged("forged-user", new Date(0))).toEqual({ ok: true });
    expect(resetStore).toHaveBeenCalledExactlyOnceWith("session-user");
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it.each(["DISABLED", "FAILED"] as const)("answers %s", async (error) => {
    vi.mocked(resetStore).mockResolvedValue({ ok: false, error });

    expect(await resetDemo()).toEqual({ ok: false, error });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
