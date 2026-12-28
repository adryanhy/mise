import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendReminder } from "@/server/agent/reminder";
import { requireAuthor, requireUser } from "@/server/auth";
import * as clinic from "@/server/clinic/edit";
import { resetStore } from "@/server/demo/reset";
import * as agenda from "@/server/panel/agenda";
import * as conversations from "@/server/panel/conversations";
import { updateScheduleSettings } from "@/server/schedule/settings";
import * as actions from "./demo-actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth", () => ({
  requireAuthor: vi.fn(),
  requireUser: vi.fn(),
}));
vi.mock("@/server/agent/reminder", () => ({ sendReminder: vi.fn() }));
vi.mock("@/server/clinic/edit");
vi.mock("@/server/demo/reset", () => ({ resetStore: vi.fn() }));
vi.mock("@/server/panel/agenda");
vi.mock("@/server/panel/conversations");
vi.mock("@/server/schedule/settings", () => ({
  updateScheduleSettings: vi.fn(),
}));

const USER = "session-user";
const AUTHOR = { id: USER, name: "Ana" };

type Action = (...args: unknown[]) => Promise<unknown>;
/**
 * The function of the server behind each action, what it gets first, and what
 * the action itself adds after the values of the browser.
 */
const cases: Record<
  keyof typeof actions,
  {
    target: unknown;
    who: unknown;
    args: number;
    fixed?: unknown[];
    /** What the function gets after `who`, when it is not `args`. */
    gets?: unknown[];
  }
> = {
  resetDemo: { target: resetStore, who: USER, args: 0 },
  getDayAgenda: { target: agenda.getDayAgenda, who: USER, args: 1 },
  getNewBooking: { target: agenda.getNewBooking, who: USER, args: 0 },
  listConversations: {
    target: conversations.listConversations,
    who: USER,
    args: 0,
  },
  countWaiting: { target: conversations.countWaiting, who: USER, args: 0 },
  getConversation: {
    target: conversations.getConversation,
    who: USER,
    args: 1,
  },
  takeOver: { target: conversations.takeOver, who: AUTHOR, args: 1 },
  sendAsReception: {
    target: conversations.sendAsReception,
    who: AUTHOR,
    args: 2,
  },
  handBack: { target: conversations.handBack, who: AUTHOR, args: 1 },
  undoHandBack: { target: conversations.undoHandBack, who: AUTHOR, args: 1 },
  searchClients: { target: agenda.searchClients, who: USER, args: 1 },
  findFreeSlots: { target: agenda.findFreeSlots, who: USER, args: 1 },
  bookByReception: { target: agenda.bookByReception, who: USER, args: 1 },
  undoBooking: { target: agenda.undoBooking, who: USER, args: 1 },
  markMissed: { target: agenda.markMissed, who: USER, args: 1 },
  sendReminder: { target: sendReminder, who: USER, args: 1 },
  sendConfirmation: {
    target: sendReminder,
    who: USER,
    args: 1,
    fixed: [undefined, "confirmation"],
  },
  getClinicInfo: { target: clinic.getClinicInfo, who: USER, args: 0 },
  updatePrice: {
    target: clinic.updateProcedure,
    who: USER,
    args: 2,
    gets: ["a", { price: "b" }],
  },
  updateHours: { target: updateScheduleSettings, who: USER, args: 1 },
};
const all = Object.entries(cases).map(([name, item]) => ({
  name,
  action: actions[name as keyof typeof actions] as Action,
  target: vi.mocked(item.target as Action),
  who: item.who,
  args: ["a", "b"].slice(0, item.args),
  fixed: item.fixed ?? [],
  gets: item.gets,
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireUser).mockResolvedValue({ id: USER });
  vi.mocked(requireAuthor).mockResolvedValue(AUTHOR);
  for (const { target } of all) target.mockResolvedValue({ ok: true });
});

describe("every action of the panel", () => {
  it("is in this list", () => {
    expect(Object.keys(actions).sort()).toEqual(Object.keys(cases).sort());
  });

  it.each(all)("$name does nothing without a session", async (item) => {
    vi.mocked(requireUser).mockRejectedValue(new Error("refused"));
    vi.mocked(requireAuthor).mockRejectedValue(new Error("refused"));

    await expect(item.action(...item.args)).rejects.toThrow("refused");
    expect(item.target).not.toHaveBeenCalled();
  });

  it.each(all)(
    "$name takes only its own values from the browser",
    async ({ action, target, who, args, fixed, gets = args }) => {
      // A forged call can send any argument, also the clock of the functions.
      const forged = [...args, "forged", new Date(0), { id: "other-user" }];

      expect(await action(...forged)).toEqual({ ok: true });
      expect(target).toHaveBeenCalledExactlyOnceWith(who, ...gets, ...fixed);
    },
  );
});

describe("the pages kept by Next.js", () => {
  it("are all read again after a reset", async () => {
    await actions.resetDemo();
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith("/", "layout");
  });

  it("show the new hours", async () => {
    await actions.updateHours({ weekdays: [], scheduleUpdatedAt: "" });
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith("/", "layout");
    vi.mocked(revalidatePath).mockClear();
    await actions.updatePrice("id", "150");
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith("/", "layout");
  });

  it("stay after an error", async () => {
    vi.mocked(resetStore).mockResolvedValue({ ok: false, error: "FAILED" });
    vi.mocked(updateScheduleSettings).mockResolvedValue({
      ok: false,
      reason: "CONFLICT",
    });
    expect(await actions.resetDemo()).toEqual({ ok: false, error: "FAILED" });
    vi.mocked(clinic.updateProcedure).mockResolvedValue({
      ok: false,
      error: "INVALID",
      fields: {},
    });
    await actions.updatePrice("id", "");
    await actions.updateHours({ weekdays: [], scheduleUpdatedAt: "" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
