import "server-only";
import type { z } from "zod";
import {
  businessNow,
  fromDbDate,
  fromDbTime,
  toDbDate,
  toDbTime,
} from "@/lib/business-date";
import {
  capacityExceptionSchema,
  removeCapacityExceptionSchema,
  scheduleSettingsSchema,
  type CapacityExceptionInput,
  type CapacityMode,
  type OverLimitDate,
  type WeekdaySchedule,
} from "@/lib/validation/schedule";
import { previewModeChange } from "@/server/schedule/availability";
import { lockStore } from "@/server/store/lock";
import { withUserStore } from "@/server/with-store";

export type ScheduleSettings = {
  capacityMode: CapacityMode;
  /** Always 7 days, from Sunday (0). A day never saved is closed. */
  weekdays: WeekdaySchedule[];
  /** Only from today on, by date. */
  exceptions: { date: string; capacity: number }[];
  scheduleUpdatedAt: string;
};

type Issues = { path: PropertyKey[]; message: string }[];
type Invalid = { ok: false; reason: "INVALID"; issues: Issues };

export type UpdateScheduleResult =
  | { ok: true; scheduleUpdatedAt: string }
  /** The schedule changed after the user read it. */
  | { ok: false; reason: "CONFLICT" }
  /**
   * The mode changes, and the dates above the limit differ from the confirmed
   * ones. Nothing was saved: show `overLimit` and ask again.
   */
  | { ok: false; reason: "CONFIRM_MODE_CHANGE"; overLimit: OverLimitDate[] }
  | Invalid;

export type CapacityExceptionResult = { ok: true } | Invalid;

const CLOSED = { capacity: null, opensAt: null, closesAt: null };

/** `userId` always comes from `requireUser`. */
export async function getScheduleSettings(
  userId: string,
  now: Date = new Date(),
): Promise<ScheduleSettings> {
  const today = toDbDate(businessNow(now).date);
  return withUserStore(userId, async (tx, storeId) => {
    const [store, weekdays, exceptions] = await Promise.all([
      tx.store.findUniqueOrThrow({
        where: { id: storeId },
        select: { capacityMode: true, scheduleUpdatedAt: true },
      }),
      tx.storeWeekday.findMany({ where: { storeId } }),
      tx.capacityException.findMany({
        where: { storeId, date: { gte: today } },
        select: { date: true, capacity: true },
        orderBy: { date: "asc" },
      }),
    ]);
    const saved = new Map(weekdays.map((day) => [day.weekday, day]));

    return {
      capacityMode: store.capacityMode,
      weekdays: [0, 1, 2, 3, 4, 5, 6].map((weekday) => {
        const day = saved.get(weekday);
        return day
          ? {
              weekday,
              capacity: day.capacity,
              opensAt: day.opensAt && fromDbTime(day.opensAt),
              closesAt: day.closesAt && fromDbTime(day.closesAt),
            }
          : { weekday, ...CLOSED };
      }),
      exceptions: exceptions.map(({ date, capacity }) => ({
        date: fromDbDate(date),
        capacity,
      })),
      scheduleUpdatedAt: store.scheduleUpdatedAt.toISOString(),
    };
  });
}

/**
 * Dates from today on that already have more places taken than their limit,
 * in the current mode. They keep their orders and only take no new ones.
 * `userId` always comes from `requireUser`.
 */
export async function listOverLimitDates(
  userId: string,
  now: Date = new Date(),
): Promise<OverLimitDate[]> {
  return withUserStore(userId, async (tx, storeId) => {
    const { capacityMode } = await tx.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { capacityMode: true },
    });
    return previewModeChange(tx, capacityMode, now);
  });
}

/**
 * Saves the mode and the week. Existing orders never change: a date above the
 * new limit only takes no new orders. `userId` always comes from `requireUser`.
 * `input` is checked here, against `scheduleSettingsSchema`.
 */
export async function updateScheduleSettings(
  userId: string,
  input: unknown,
  now: Date = new Date(),
): Promise<UpdateScheduleResult> {
  const parsed = scheduleSettingsSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);

  const { capacityMode, weekdays, scheduleUpdatedAt, confirmedOverLimit } =
    parsed.data;
  const seen = new Date(scheduleUpdatedAt);

  return withUserStore<UpdateScheduleResult>(userId, async (tx, storeId) => {
    // Before reading, so that the version and the preview stay valid until the end.
    await lockStore(tx, storeId);
    const current = await tx.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { capacityMode: true, scheduleUpdatedAt: true, updatedAt: true },
    });
    if (current.scheduleUpdatedAt.getTime() !== seen.getTime()) {
      return { ok: false, reason: "CONFLICT" };
    }

    if (capacityMode !== current.capacityMode) {
      // With the limits sent now, which are saved together with the mode.
      const overLimit = await previewModeChange(
        tx,
        capacityMode,
        now,
        weekdays,
      );
      // An empty list leaves nothing to confirm, even after an older one.
      if (
        overLimit.length > 0 &&
        !sameDates(overLimit, confirmedOverLimit ?? [])
      ) {
        return { ok: false, reason: "CONFIRM_MODE_CHANGE", overLimit };
      }
    }

    // Later than the version that the user saw, even with the clock behind.
    const next = new Date(Math.max(now.getTime(), seen.getTime() + 1));
    await tx.store.update({
      where: { id: storeId },
      // The other settings keep their version, so a tab open on them still saves.
      data: {
        capacityMode,
        scheduleUpdatedAt: next,
        updatedAt: current.updatedAt,
      },
    });
    for (const { weekday, capacity, opensAt, closesAt } of weekdays) {
      const data = {
        capacity,
        opensAt: opensAt && toDbTime(opensAt),
        closesAt: closesAt && toDbTime(closesAt),
      };
      await tx.storeWeekday.upsert({
        where: { storeId_weekday: { storeId, weekday } },
        create: { storeId, weekday, ...data },
        update: data,
      });
    }
    return { ok: true, scheduleUpdatedAt: next.toISOString() };
  });
}

/**
 * Sets the limit of one date, from today on. A second exception for the same
 * date replaces the first. `userId` always comes from `requireUser`.
 */
export async function setCapacityException(
  userId: string,
  input: CapacityExceptionInput,
  now: Date = new Date(),
): Promise<CapacityExceptionResult> {
  const parsed = capacityExceptionSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { date, capacity } = parsed.data;
  if (date < businessNow(now).date) return pastDate();

  await withUserStore(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const key = { storeId, date: toDbDate(date) };
    await tx.capacityException.upsert({
      where: { storeId_date: key },
      create: { ...key, capacity },
      update: { capacity },
    });
  });
  return { ok: true };
}

/** The date goes back to the limit of its weekday. `userId` always comes from `requireUser`. */
export async function removeCapacityException(
  userId: string,
  input: z.input<typeof removeCapacityExceptionSchema>,
  now: Date = new Date(),
): Promise<CapacityExceptionResult> {
  const parsed = removeCapacityExceptionSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  if (parsed.data.date < businessNow(now).date) return pastDate();

  await withUserStore(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    await tx.capacityException.deleteMany({
      where: { storeId, date: toDbDate(parsed.data.date) },
    });
  });
  return { ok: true };
}

/** Past dates stay as they were, for the orders already taken on them. */
function pastDate(): Invalid {
  return {
    ok: false,
    reason: "INVALID",
    issues: [
      { path: ["date"], message: "Escolha uma data de hoje em diante." },
    ],
  };
}

function invalid(error: z.ZodError): Invalid {
  const issues = error.issues.map(({ path, message }) => ({ path, message }));
  return { ok: false, reason: "INVALID", issues };
}

function sameDates(a: OverLimitDate[], b: OverLimitDate[]): boolean {
  const key = (list: OverLimitDate[]) =>
    JSON.stringify(
      list
        .map(({ date, used, capacity }) => [date, used, capacity])
        .sort(([x], [y]) => String(x).localeCompare(String(y))),
    );
  return key(a) === key(b);
}
