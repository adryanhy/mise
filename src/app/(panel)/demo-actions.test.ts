import { revalidatePath } from "next/cache";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendReminder } from "@/server/agent/reminder";
import { requireAuthor, requireUser } from "@/server/auth";
import * as catalog from "@/server/clinic/catalog";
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
vi.mock("@/server/clinic/catalog");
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
  getEditableCatalog: {
    target: catalog.getEditableCatalog,
    who: USER,
    args: 0,
  },
  createProcedure: { target: clinic.createProcedure, who: USER, args: 1 },
  updateProcedure: { target: clinic.updateProcedure, who: USER, args: 2 },
  setProcedureActive: {
    target: clinic.setProcedureActive,
    who: USER,
    args: 2,
  },
  deleteProcedure: { target: clinic.deleteProcedure, who: USER, args: 1 },
  createProfessional: { target: clinic.createProfessional, who: USER, args: 1 },
  updateProfessional: { target: clinic.updateProfessional, who: USER, args: 2 },
  setProfessionalActive: {
    target: clinic.setProfessionalActive,
    who: USER,
    args: 2,
  },
  deleteProfessional: { target: clinic.deleteProfessional, who: USER, args: 1 },
  createPackage: { target: clinic.createPackage, who: USER, args: 1 },
  updatePackage: { target: clinic.updatePackage, who: USER, args: 2 },
  deletePackage: { target: clinic.deletePackage, who: USER, args: 1 },
  updateAddress: { target: clinic.updateAddress, who: USER, args: 1 },
  updateHours: { target: updateScheduleSettings, who: USER, args: 1 },
};
const all = Object.entries(cases).map(([name, item]) => ({
  name,
  action: actions[name as keyof typeof actions] as Action,
  target: vi.mocked(item.target as Action),
  who: item.who,
  args: ["a", "b"].slice(0, item.args),
  fixed: item.fixed ?? [],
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
    async ({ action, target, who, args, fixed }) => {
      // A forged call can send any argument, also the clock of the functions.
      const forged = [...args, "forged", new Date(0), { id: "other-user" }];

      expect(await action(...forged)).toEqual({ ok: true });
      expect(target).toHaveBeenCalledExactlyOnceWith(who, ...args, ...fixed);
    },
  );
});

describe("the pages kept by Next.js", () => {
  it("are all read again after a reset", async () => {
    await actions.resetDemo();
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith("/", "layout");
  });

  const changes = all.filter(({ name }) =>
    /^(update|create|delete|set)/.test(name),
  );
  it.each(changes)("show the clinic after $name", async (item) => {
    await item.action(...item.args);
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith("/", "layout");
  });

  it.each(all)("stay after an error of $name", async (item) => {
    const refusal = { ok: false, error: "FAILED" };
    item.target.mockResolvedValue(refusal);
    expect(await item.action(...item.args)).toEqual(refusal);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
