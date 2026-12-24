type Timed = { time: string; status: string };

export type AgendaRow<T> =
  | { type: "appointment"; time: string; item: T }
  | { type: "free"; time: string };

/** The next one that still counts, or undefined. `items` come by time. */
export function findNext<T extends { startsAt: string; status: string }>(
  items: T[],
  now: Date,
): T | undefined {
  return items.find(
    ({ startsAt, status }) =>
      (status === "pending" || status === "confirmed") &&
      new Date(startsAt) > now,
  );
}

/**
 * The appointments, by time, with the first free time of each gap between them.
 * Showing every free time would hide the appointments. A cancelled one leaves
 * its time free.
 */
export function withFreeTimes<T extends Timed>(
  items: T[],
  freeTimes: string[],
): AgendaRow<T>[] {
  const taken = [
    ...new Set(
      items
        .filter(({ status }) => status !== "cancelled")
        .map(({ time }) => time),
    ),
  ].sort();
  const sorted = [...freeTimes].sort();
  const free = ["", ...taken].flatMap((from, index) => {
    const to = taken[index] ?? "24:00";
    return sorted.find((time) => time > from && time < to) ?? [];
  });
  return [
    ...items.map((item) => ({
      type: "appointment" as const,
      time: item.time,
      item,
    })),
    ...free.map((time) => ({ type: "free" as const, time })),
  ].sort((a, b) => a.time.localeCompare(b.time));
}

/**
 * One search for each professional, with the shortest procedure that they do.
 * Together, the answers have every time when somebody can start something.
 */
export function shortestOffers(
  procedures: { id: string; durationMin: number; professionalIds: string[] }[],
): { procedureId: string; professionalId: string }[] {
  const shortest = new Map<string, { id: string; durationMin: number }>();
  for (const procedure of procedures) {
    for (const professionalId of procedure.professionalIds) {
      const current = shortest.get(professionalId);
      if (!current || procedure.durationMin < current.durationMin) {
        shortest.set(professionalId, procedure);
      }
    }
  }
  return [...shortest].map(([professionalId, { id }]) => ({
    procedureId: id,
    professionalId,
  }));
}
