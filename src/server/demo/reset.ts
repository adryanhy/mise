import "server-only";
import { toDbTime } from "@/lib/business-date";
import { getEnv } from "@/lib/env";
import { lockStore } from "@/server/store/lock";
import { withUserStore, type Tx } from "@/server/with-store";
import {
  buildDemo,
  CLIENTS,
  CLINIC,
  PACKAGES,
  PROCEDURES,
  PROFESSIONALS,
  WEEK,
} from "./seed-estetica";

export type ResetDemoResult =
  { ok: true } | { ok: false; error: "DISABLED" | "FAILED" };

/** Finds the id that the database gave to each name. */
function idsByName(rows: { id: string; name: string }[]) {
  const ids = new Map(rows.map(({ id, name }) => [name, id]));
  return (name: string): string => {
    const id = ids.get(name);
    if (!id) throw new Error("The example has a name that does not exist");
    return id;
  };
}

async function clearStore(tx: Tx, storeId: string) {
  const where = { storeId };
  // Children first: the foreign keys refuse the other order.
  await tx.message.deleteMany({ where });
  await tx.conversation.deleteMany({ where });
  await tx.appointment.deleteMany({ where });
  await tx.client.deleteMany({ where });
  await tx.package.deleteMany({ where });
  await tx.procedureProfessional.deleteMany({ where });
  await tx.procedure.deleteMany({ where });
  await tx.professional.deleteMany({ where });
}

async function restoreClinic(tx: Tx, storeId: string, now: Date) {
  const current = await tx.store.findUniqueOrThrow({
    where: { id: storeId },
    select: { updatedAt: true, scheduleUpdatedAt: true },
  });
  // A tab open on the old settings must not save them over the example.
  const after = (seen: Date) =>
    new Date(Math.max(now.getTime(), seen.getTime() + 1));
  await tx.store.update({
    where: { id: storeId },
    data: {
      ...CLINIC,
      updatedAt: after(current.updatedAt),
      scheduleUpdatedAt: after(current.scheduleUpdatedAt),
    },
  });

  for (const [weekday, { opensAt, closesAt }] of WEEK.entries()) {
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
}

async function createExample(tx: Tx, storeId: string, now: Date) {
  const select = { id: true, name: true };
  const professionalId = idsByName(
    await tx.professional.createManyAndReturn({
      data: PROFESSIONALS.map((row) => ({ storeId, ...row })),
      select,
    }),
  );
  const procedureId = idsByName(
    await tx.procedure.createManyAndReturn({
      data: PROCEDURES.map(({ name, durationMin, priceCents }) => ({
        storeId,
        name,
        durationMin,
        priceCents,
      })),
      select,
    }),
  );
  await tx.procedureProfessional.createMany({
    data: PROCEDURES.flatMap(({ name, professionals }) =>
      professionals.map((professional) => ({
        storeId,
        procedureId: procedureId(name),
        professionalId: professionalId(professional),
      })),
    ),
  });
  await tx.package.createMany({
    data: PACKAGES.map(({ procedure, ...row }) => ({
      storeId,
      procedureId: procedureId(procedure),
      ...row,
    })),
  });
  const clientId = idsByName(
    await tx.client.createManyAndReturn({
      data: CLIENTS.map((row) => ({ storeId, ...row })),
      select,
    }),
  );

  const { appointments, conversations } = buildDemo(now);
  await tx.appointment.createMany({
    data: appointments.map(({ client, procedure, professional, ...row }) => ({
      storeId,
      clientId: clientId(client),
      procedureId: procedureId(procedure),
      professionalId: professionalId(professional),
      source: "seed" as const,
      ...row,
    })),
  });
  for (const { client, messages, ...row } of conversations) {
    const { id: conversationId } = await tx.conversation.create({
      data: {
        storeId,
        clientId: clientId(client),
        lastMessageAt: messages.at(-1)?.createdAt,
        ...row,
      },
      select: { id: true },
    });
    await tx.message.createMany({
      data: messages.map((message) => ({
        storeId,
        conversationId,
        ...message,
      })),
    });
  }
}

/**
 * Deletes everything of the store of the user, except the store and its members,
 * and creates the example again. All or nothing. Only for a store marked as a
 * demo, which the database also checks. `userId` always comes from `requireUser`.
 */
export async function resetStore(
  userId: string,
  now: Date = new Date(),
): Promise<ResetDemoResult> {
  // Here, next to the deletion, so that no caller can forget it.
  if (!getEnv().DEMO_MODE) return { ok: false, error: "DISABLED" };

  try {
    return await withUserStore(
      userId,
      async (tx, storeId): Promise<ResetDemoResult> => {
        await lockStore(tx, storeId);
        const { isDemo } = await tx.store.findUniqueOrThrow({
          where: { id: storeId },
          select: { isDemo: true },
        });
        if (!isDemo) return { ok: false, error: "DISABLED" };
        await clearStore(tx, storeId);
        await restoreClinic(tx, storeId, now);
        await createExample(tx, storeId, now);
        return { ok: true };
      },
      { timeout: 15_000 },
    );
  } catch (error) {
    // Only the name: the message can have data of the store.
    const reason = error instanceof Error ? error.name : "unknown";
    console.error(`Demo reset failed: ${reason}`);
    return { ok: false, error: "FAILED" };
  }
}
