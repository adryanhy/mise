import "server-only";
import { fromDbTime, toDbTime } from "@/lib/business-date";
import {
  scheduleSettingsSchema,
  type WeekdaySchedule,
} from "@/lib/validation/schedule";
import { lockStore } from "@/server/store/lock";
import { withUserStore } from "@/server/with-store";

export type ScheduleSettings = {
  /** Always 7 days, from Sunday (0). A day never saved is closed. */
  weekdays: WeekdaySchedule[];
  scheduleUpdatedAt: string;
};

export type UpdateScheduleResult =
  | { ok: true; scheduleUpdatedAt: string }
  /** The schedule changed after the user read it. */
  | { ok: false; reason: "CONFLICT" }
  | {
      ok: false;
      reason: "INVALID";
      issues: { path: PropertyKey[]; message: string }[];
    };

/** `userId` always comes from `requireUser`. */
export async function getScheduleSettings(
  userId: string,
): Promise<ScheduleSettings> {
  return withUserStore(userId, async (tx, storeId) => {
    const [store, weekdays] = await Promise.all([
      tx.store.findUniqueOrThrow({
        where: { id: storeId },
        select: { scheduleUpdatedAt: true },
      }),
      tx.storeWeekday.findMany({ where: { storeId } }),
    ]);
    const saved = new Map(weekdays.map((day) => [day.weekday, day]));

    return {
      weekdays: [0, 1, 2, 3, 4, 5, 6].map((weekday) => {
        const { opensAt = null, closesAt = null } = saved.get(weekday) ?? {};
        return {
          weekday,
          opensAt: opensAt && fromDbTime(opensAt),
          closesAt: closesAt && fromDbTime(closesAt),
        };
      }),
      scheduleUpdatedAt: store.scheduleUpdatedAt.toISOString(),
    };
  });
}

/**
 * Saves the week. `userId` always comes from `requireUser`. `input` is checked
 * here, against `scheduleSettingsSchema`.
 */
export async function updateScheduleSettings(
  userId: string,
  input: unknown,
  now: Date = new Date(),
): Promise<UpdateScheduleResult> {
  const parsed = scheduleSettingsSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(({ path, message }) => ({
      path,
      message,
    }));
    return { ok: false, reason: "INVALID", issues };
  }

  const { weekdays, scheduleUpdatedAt } = parsed.data;
  const seen = new Date(scheduleUpdatedAt);

  return withUserStore<UpdateScheduleResult>(userId, async (tx, storeId) => {
    // Before reading, so that the version stays valid until the end.
    await lockStore(tx, storeId);
    const current = await tx.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { scheduleUpdatedAt: true, updatedAt: true },
    });
    if (current.scheduleUpdatedAt.getTime() !== seen.getTime()) {
      return { ok: false, reason: "CONFLICT" };
    }

    // Later than the version that the user saw, even with the clock behind.
    const next = new Date(Math.max(now.getTime(), seen.getTime() + 1));
    await tx.store.update({
      where: { id: storeId },
      // The other settings keep their version, so a tab open on them still saves.
      data: { scheduleUpdatedAt: next, updatedAt: current.updatedAt },
    });
    for (const { weekday, opensAt, closesAt } of weekdays) {
      const data = {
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
