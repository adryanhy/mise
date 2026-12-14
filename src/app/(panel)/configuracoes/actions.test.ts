import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/server/auth";
import { updateStoreSettings } from "@/server/store/settings";
import { saveSettings } from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/server/store/settings", () => ({ updateStoreSettings: vi.fn() }));

const values = {
  name: "Loja",
  pixKeyType: "email",
  pixKey: "loja@example.com",
  deposit: "50",
  deliveryFee: "",
  cancellationPolicy: "Sem devolução.",
  updatedAt: "2026-01-02T03:04:05.678Z",
};

function form() {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireUser).mockResolvedValue({ id: "session-user" });
});

describe("saveSettings", () => {
  it("does nothing when the login check refuses the request", async () => {
    vi.mocked(requireUser).mockRejectedValue(new Error("refused"));

    await expect(saveSettings(null, form())).rejects.toThrow("refused");
    expect(updateStoreSettings).not.toHaveBeenCalled();
  });

  it("uses only the user of the session", async () => {
    vi.mocked(updateStoreSettings).mockResolvedValue({
      ok: true,
      updatedAt: "2026-01-02T03:04:06.000Z",
    });
    const data = form();
    data.set("id", "forged");
    data.set("userId", "forged");
    data.set("storeId", "forged");

    expect(await saveSettings(null, data)).toEqual({ status: "saved" });
    expect(updateStoreSettings).toHaveBeenCalledExactlyOnceWith(
      "session-user",
      {
        name: "Loja",
        pixKeyType: "email",
        pixKey: "loja@example.com",
        depositBps: 5000,
        deliveryFeeCents: null,
        cancellationPolicy: "Sem devolução.",
        updatedAt: values.updatedAt,
      },
    );
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("gives back what the user typed when nothing was saved", async () => {
    vi.mocked(updateStoreSettings).mockResolvedValueOnce({
      ok: false,
      reason: "CONFLICT",
    });
    expect(await saveSettings(null, form())).toEqual({
      status: "conflict",
      values,
    });

    vi.mocked(updateStoreSettings).mockResolvedValueOnce({
      ok: false,
      reason: "INVALID",
      issues: [{ path: ["depositBps"], message: "Errado." }],
    });
    expect(await saveSettings(null, form())).toEqual({
      status: "invalid",
      values,
      errors: { deposit: "Errado." },
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
