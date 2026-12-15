import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/server/auth";
import {
  removeCapacityException,
  setCapacityException,
  updateScheduleSettings,
} from "@/server/schedule/settings";
import { removeException, saveException, saveSchedule } from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/server/schedule/settings", () => ({
  updateScheduleSettings: vi.fn(),
  setCapacityException: vi.fn(),
  removeCapacityException: vi.fn(),
}));

const VERSION = "2026-01-02T03:04:05.678Z";
const LIST = [{ date: "2026-12-15", used: 3, capacity: 2 }];

function scheduleData(fields: Record<string, string> = {}) {
  const data = new FormData();
  const values = {
    capacityMode: "units",
    scheduleUpdatedAt: VERSION,
    "capacity-1": "5",
    "opensAt-1": "09:00",
    "closesAt-1": "18:00",
    // Fields that the actions must ignore.
    userId: "forged",
    storeId: "forged",
    ...fields,
  };
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const emptyDay = { capacity: "", opensAt: "", closesAt: "" };
const values = {
  capacityMode: "units",
  scheduleUpdatedAt: VERSION,
  weekdays: [
    emptyDay,
    { capacity: "5", opensAt: "09:00", closesAt: "18:00" },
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

describe("every action", () => {
  it.each([
    ["saveSchedule", () => saveSchedule(null, scheduleData())],
    ["saveException", () => saveException(null, new FormData())],
    ["removeException", () => removeException(null, new FormData())],
  ])("%s does nothing without a session", async (_name, run) => {
    vi.mocked(requireUser).mockRejectedValue(new Error("refused"));

    await expect(run()).rejects.toThrow("refused");
    expect(updateScheduleSettings).not.toHaveBeenCalled();
    expect(setCapacityException).not.toHaveBeenCalled();
    expect(removeCapacityException).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("saveSchedule", () => {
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
      capacityMode: "units",
      scheduleUpdatedAt: VERSION,
      weekdays: [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
        weekday === 1
          ? { weekday, capacity: 5, opensAt: "09:00", closesAt: "18:00" }
          : { weekday, capacity: null, opensAt: null, closesAt: null },
      ),
    });
    expect(revalidatePath).toHaveBeenCalledWith("/capacidade");
  });

  it("asks to confirm the list of the server, and says when it changed", async () => {
    vi.mocked(updateScheduleSettings).mockResolvedValue({
      ok: false,
      reason: "CONFIRM_MODE_CHANGE",
      overLimit: LIST,
    });

    expect(await saveSchedule(null, scheduleData())).toEqual({
      status: "confirm",
      values,
      overLimit: LIST,
      again: false,
    });
    expect(
      await saveSchedule(
        null,
        scheduleData({ confirmedOverLimit: JSON.stringify([]) }),
      ),
    ).toMatchObject({ status: "confirm", again: true });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("sends the confirmed list to the server", async () => {
    vi.mocked(updateScheduleSettings).mockResolvedValue({
      ok: true,
      scheduleUpdatedAt: VERSION,
    });

    await saveSchedule(
      null,
      scheduleData({ confirmedOverLimit: JSON.stringify(LIST) }),
    );

    expect(vi.mocked(updateScheduleSettings).mock.calls[0]![1]).toMatchObject({
      confirmedOverLimit: LIST,
    });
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

describe("saveException", () => {
  const data = (date: string, capacity: string) => {
    const form = new FormData();
    form.set("date", date);
    form.set("capacity", capacity);
    form.set("storeId", "forged");
    return form;
  };

  it("saves for the user of the session", async () => {
    vi.mocked(setCapacityException).mockResolvedValue({ ok: true });

    expect(await saveException(null, data("2026-12-25", "0"))).toEqual({
      status: "saved",
      date: "2026-12-25",
    });
    expect(setCapacityException).toHaveBeenCalledExactlyOnceWith(
      "session-user",
      { date: "2026-12-25", capacity: 0 },
    );
    expect(revalidatePath).toHaveBeenCalledWith("/capacidade");
  });

  it("gives back the errors under the fields", async () => {
    vi.mocked(setCapacityException).mockResolvedValue({
      ok: false,
      reason: "INVALID",
      issues: [
        { path: ["date"], message: "Escolha uma data de hoje em diante." },
      ],
    });

    expect(await saveException(null, data("2020-01-01", "2"))).toEqual({
      status: "invalid",
      values: { date: "2020-01-01", capacity: "2" },
      errors: { date: "Escolha uma data de hoje em diante." },
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("removeException", () => {
  it("removes for the user of the session", async () => {
    vi.mocked(removeCapacityException).mockResolvedValue({ ok: true });
    const data = new FormData();
    data.set("date", "2026-12-25");
    data.set("userId", "forged");

    expect(await removeException(null, data)).toEqual({ status: "removed" });
    expect(removeCapacityException).toHaveBeenCalledExactlyOnceWith(
      "session-user",
      { date: "2026-12-25" },
    );
  });

  it("shows the refusal and reloads the list", async () => {
    vi.mocked(removeCapacityException).mockResolvedValue({
      ok: false,
      reason: "INVALID",
      issues: [
        { path: ["date"], message: "Escolha uma data de hoje em diante." },
      ],
    });

    expect(await removeException(null, new FormData())).toEqual({
      status: "refused",
      message: "Escolha uma data de hoje em diante.",
    });
    expect(removeCapacityException).toHaveBeenCalledWith("session-user", {
      date: "",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/capacidade");
  });
});
