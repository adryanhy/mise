import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/server/auth";
import { updateScheduleSettings } from "@/server/schedule/settings";
import { saveSchedule } from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/server/schedule/settings", () => ({
  updateScheduleSettings: vi.fn(),
}));

const VERSION = "2026-01-02T03:04:05.678Z";

function scheduleData() {
  const data = new FormData();
  const values = {
    scheduleUpdatedAt: VERSION,
    "opensAt-1": "09:00",
    "closesAt-1": "18:00",
    // Fields that the action must ignore.
    userId: "forged",
    storeId: "forged",
  };
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const emptyDay = { opensAt: "", closesAt: "" };
const values = {
  scheduleUpdatedAt: VERSION,
  weekdays: [
    emptyDay,
    { opensAt: "09:00", closesAt: "18:00" },
    emptyDay,
    emptyDay,
    emptyDay,
    emptyDay,
    emptyDay,
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireUser).mockResolvedValue({ id: "session-user" });
});

describe("saveSchedule", () => {
  it("does nothing without a session", async () => {
    vi.mocked(requireUser).mockRejectedValue(new Error("refused"));

    await expect(saveSchedule(null, scheduleData())).rejects.toThrow("refused");
    expect(updateScheduleSettings).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("uses only the user of the session and the seven days", async () => {
    vi.mocked(updateScheduleSettings).mockResolvedValue({
      ok: true,
      scheduleUpdatedAt: VERSION,
    });

    expect(await saveSchedule(null, scheduleData())).toEqual({
      status: "saved",
    });
    const [userId, input] = vi.mocked(updateScheduleSettings).mock.calls[0]!;
    expect(userId).toBe("session-user");
    expect(input).toEqual({
      scheduleUpdatedAt: VERSION,
      weekdays: [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
        weekday === 1
          ? { weekday, opensAt: "09:00", closesAt: "18:00" }
          : { weekday, opensAt: null, closesAt: null },
      ),
    });
    expect(revalidatePath).toHaveBeenCalledWith("/capacidade");
  });

  it("gives back what the user typed when nothing was saved", async () => {
    vi.mocked(updateScheduleSettings).mockResolvedValueOnce({
      ok: false,
      reason: "CONFLICT",
    });
    expect(await saveSchedule(null, scheduleData())).toEqual({
      status: "conflict",
      values,
    });

    vi.mocked(updateScheduleSettings).mockResolvedValueOnce({
      ok: false,
      reason: "INVALID",
      issues: [{ path: ["weekdays", 1, "closesAt"], message: "Errado." }],
    });
    expect(await saveSchedule(null, scheduleData())).toEqual({
      status: "invalid",
      values,
      errors: { "closesAt-1": "Errado." },
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
