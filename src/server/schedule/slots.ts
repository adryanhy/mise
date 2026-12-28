import "server-only";
import {
  addDays,
  businessInstant,
  businessNow,
  fromDbTime,
} from "@/lib/business-date";
import { withUserStore, type Tx } from "@/server/with-store";
import { dayOf, evaluateSlot, startTimes, type Schedule } from "./availability";

export type Slot = {
  /** ISO, in UTC. */
  startsAt: string;
  professionalId: string;
  professionalName: string;
};

export type DayWithSlots = { date: string; slots: Slot[] };

type SlotQuery = { procedureId: string; professionalId?: string };

/** What decides when a procedure can be booked. */
export type Offer = {
  durationMin: number;
  stepMin: number;
  schedule: Schedule;
  professionals: { id: string; name: string }[];
};

/** These keep the time of the professional. The others free it. */
export const ACTIVE_STATUSES = ["pending", "confirmed"] as const;

const MINUTE = 60_000;
/** Ends the search when a store never opens. */
const SEARCH_DAYS = 366;

async function loadSchedule(tx: Tx, storeId: string): Promise<Schedule> {
  const weekdays = await tx.storeWeekday.findMany({ where: { storeId } });
  return new Map(
    weekdays.map(({ weekday, opensAt, closesAt }) => [
      weekday,
      {
        opensAt: opensAt && fromDbTime(opensAt),
        closesAt: closesAt && fromDbTime(closesAt),
      },
    ]),
  );
}

/**
 * Null when the procedure does not exist, is inactive, or nobody active does it.
 * With `professionalId`, only this professional counts.
 */
export async function loadOffer(
  tx: Tx,
  storeId: string,
  { procedureId, professionalId }: SlotQuery,
): Promise<Offer | null> {
  const procedure = await tx.procedure.findFirst({
    where: { id: procedureId, storeId, active: true },
    select: {
      durationMin: true,
      store: { select: { slotStepMin: true } },
      professionals: {
        where: { professionalId, active: true, professional: { active: true } },
        select: { professional: { select: { id: true, name: true } } },
        orderBy: [{ professional: { name: "asc" } }, { professionalId: "asc" }],
      },
    },
  });
  if (!procedure?.professionals.length) return null;

  return {
    durationMin: procedure.durationMin,
    stepMin: procedure.store.slotStepMin,
    schedule: await loadSchedule(tx, storeId),
    professionals: procedure.professionals.map((row) => row.professional),
  };
}

/** The free slots of each date from `from`, for `days` calendar days. */
async function findSlots(
  userId: string,
  query: SlotQuery,
  from: string,
  days: number,
  now: Date,
): Promise<DayWithSlots[]> {
  return withUserStore(userId, async (tx, storeId) => {
    const offer = await loadOffer(tx, storeId, query);
    if (!offer) return [];
    const { schedule, professionals, durationMin, stepMin } = offer;

    const busy = await tx.appointment.findMany({
      where: {
        storeId,
        professionalId: { in: professionals.map(({ id }) => id) },
        status: { in: [...ACTIVE_STATUSES] },
        startsAt: { lt: businessInstant(addDays(from, days), "00:00") },
        endsAt: { gt: businessInstant(from, "00:00") },
      },
      select: { professionalId: true, startsAt: true, endsAt: true },
    });
    const clock = businessNow(now);

    return Array.from({ length: days }, (_, day) => {
      const date = addDays(from, day);
      const hours = dayOf(schedule, date);
      const times = hours ? startTimes(hours, durationMin, stepMin) : [];
      const slots = times
        .filter((time) => evaluateSlot(schedule, clock, date, time).ok)
        .flatMap((time) => {
          const startsAt = businessInstant(date, time);
          const endsAt = new Date(startsAt.getTime() + durationMin * MINUTE);
          return professionals
            .filter(
              ({ id }) =>
                !busy.some(
                  (other) =>
                    other.professionalId === id &&
                    other.startsAt < endsAt &&
                    other.endsAt > startsAt,
                ),
            )
            .map(({ id, name }) => ({
              startsAt: startsAt.toISOString(),
              professionalId: id,
              professionalName: name,
            }));
        });
      return { date, slots };
    });
  });
}

/**
 * The free slots of a date, by time and then by professional. Without
 * `professionalId`, of everyone who does the procedure. `userId` always comes
 * from `requireUser`, here and in the functions below.
 */
export async function freeSlots(
  userId: string,
  { date, ...query }: SlotQuery & { date: string },
  now: Date = new Date(),
): Promise<Slot[]> {
  const [day] = await findSlots(userId, query, date, 1, now);
  return day?.slots ?? [];
}

/** Only the dates with a free slot, in `maxDays` calendar days from `fromDate`. */
export async function nextDaysWithSlots(
  userId: string,
  {
    fromDate,
    maxDays = 14,
    ...query
  }: SlotQuery & {
    fromDate: string;
    maxDays?: number;
  },
  now: Date = new Date(),
): Promise<DayWithSlots[]> {
  const days = await findSlots(userId, query, fromDate, maxDays, now);
  return days.filter(({ slots }) => slots.length > 0);
}

/** The first `count` dates from `from` when the store opens, busy or not. */
export async function openDays(
  userId: string,
  from: string,
  count: number,
): Promise<string[]> {
  const schedule = await withUserStore(userId, loadSchedule);
  const dates: string[] = [];
  for (let day = 0; day < SEARCH_DAYS && dates.length < count; day++) {
    const date = addDays(from, day);
    if (dayOf(schedule, date)) dates.push(date);
  }
  return dates;
}
