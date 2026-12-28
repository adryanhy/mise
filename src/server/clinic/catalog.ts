import "server-only";
import { ACTIVE_STATUSES } from "@/server/schedule/slots";
import { withUserStore } from "@/server/with-store";

export type {
  AppointmentStatus,
  ConversationState,
  HandoffReason,
} from "@/generated/prisma/client";

export type Clinic = {
  name: string;
  /** For `getTerms`. */
  segment: string;
  addressLine: string | null;
  addressDistrict: string | null;
  addressReference: string | null;
  phone: string | null;
  slotStepMin: number;
};

/** `roleLabel` can be empty. */
export type Professional = { id: string; name: string; roleLabel: string };

export type Procedure = {
  id: string;
  name: string;
  /** From 5 to 480, in steps of 5. */
  durationMin: number;
  priceCents: number;
  /** Who does it now. Empty: it cannot be booked. */
  professionalIds: string[];
};

export type Package = {
  id: string;
  procedureId: string;
  name: string;
  sessionsTotal: number;
  priceCents: number;
};

/** With any appointment, past or future, it can only be deactivated. */
export type Usage = {
  /** Pending or confirmed, from now on. They stay after a deactivation. */
  futureAppointments: number;
  hasAppointments: boolean;
};

/** What the screens that edit show: the inactive ones too. */
export type EditableCatalog = {
  procedures: (Omit<Procedure, "professionalIds"> & {
    active: boolean;
    /** Deleted together with it. */
    packages: { id: string; name: string }[];
  } & Usage)[];
  professionals: (Professional & { active: boolean } & Usage)[];
  /** Who does what. Inactive: does not do it anymore. */
  pairs: ({
    procedureId: string;
    professionalId: string;
    active: boolean;
  } & Usage)[];
  packages: (Package & { procedureName: string; procedureActive: boolean })[];
};

const byName = [{ name: "asc" }, { id: "asc" }] as const;

/** `userId` always comes from `requireUser`, here and in the functions below. */
export async function getClinic(userId: string): Promise<Clinic> {
  return withUserStore(userId, (tx, storeId) =>
    tx.store.findUniqueOrThrow({
      where: { id: storeId },
      select: {
        name: true,
        segment: true,
        addressLine: true,
        addressDistrict: true,
        addressReference: true,
        phone: true,
        slotStepMin: true,
      },
    }),
  );
}

/** Only the active ones. */
export async function listProfessionals(
  userId: string,
): Promise<Professional[]> {
  return withUserStore(userId, (tx, storeId) =>
    tx.professional.findMany({
      where: { storeId, active: true },
      select: { id: true, name: true, roleLabel: true },
      orderBy: [...byName],
    }),
  );
}

/** Only the active ones, also when nobody does them now. */
export async function listProcedures(userId: string): Promise<Procedure[]> {
  const procedures = await withUserStore(userId, (tx, storeId) =>
    tx.procedure.findMany({
      where: { storeId, active: true },
      select: {
        id: true,
        name: true,
        durationMin: true,
        priceCents: true,
        professionals: {
          where: { active: true, professional: { active: true } },
          select: { professionalId: true },
          orderBy: { professionalId: "asc" },
        },
      },
      orderBy: [...byName],
    }),
  );
  return procedures.map(({ professionals, ...procedure }) => ({
    ...procedure,
    professionalIds: professionals.map(({ professionalId }) => professionalId),
  }));
}

/** Only those of active procedures. */
export async function listPackages(userId: string): Promise<Package[]> {
  return withUserStore(userId, (tx, storeId) =>
    tx.package.findMany({
      where: { storeId, procedure: { active: true } },
      select: {
        id: true,
        procedureId: true,
        name: true,
        sessionsTotal: true,
        priceCents: true,
      },
      orderBy: [...byName],
    }),
  );
}

const usageOf = (pairs: Usage[]): Usage => ({
  futureAppointments: pairs.reduce(
    (total, { futureAppointments }) => total + futureAppointments,
    0,
  ),
  hasAppointments: pairs.some(({ hasAppointments }) => hasAppointments),
});

/** Never for the agent, which only knows what is active. */
export async function getEditableCatalog(
  userId: string,
  now: Date = new Date(),
): Promise<EditableCatalog> {
  return withUserStore(userId, async (tx, storeId) => {
    const where = { storeId };
    const procedures = await tx.procedure.findMany({
      where,
      select: {
        id: true,
        name: true,
        durationMin: true,
        priceCents: true,
        active: true,
      },
      orderBy: [...byName],
    });
    const professionals = await tx.professional.findMany({
      where,
      select: { id: true, name: true, roleLabel: true, active: true },
      orderBy: [...byName],
    });
    const packages = await tx.package.findMany({
      where,
      select: {
        id: true,
        procedureId: true,
        name: true,
        sessionsTotal: true,
        priceCents: true,
        procedure: { select: { name: true, active: true } },
      },
      orderBy: [...byName],
    });
    const rows = await tx.procedureProfessional.findMany({
      where,
      select: { procedureId: true, professionalId: true, active: true },
      orderBy: [{ procedureId: "asc" }, { professionalId: "asc" }],
    });
    const used = await tx.appointment.groupBy({
      by: ["procedureId", "professionalId"],
      where,
    });
    const future = await tx.appointment.groupBy({
      by: ["procedureId", "professionalId"],
      where: {
        ...where,
        status: { in: [...ACTIVE_STATUSES] },
        startsAt: { gt: now },
      },
      _count: true,
    });

    // Every appointment has its pair, so the pairs have all of them.
    const pairs = rows.map((pair) => {
      const isSame = (other: { procedureId: string; professionalId: string }) =>
        other.procedureId === pair.procedureId &&
        other.professionalId === pair.professionalId;
      return {
        ...pair,
        futureAppointments: future.find(isSame)?._count ?? 0,
        hasAppointments: used.some(isSame),
      };
    });
    return {
      procedures: procedures.map((procedure) => ({
        ...procedure,
        packages: packages
          .filter(({ procedureId }) => procedureId === procedure.id)
          .map(({ id, name }) => ({ id, name })),
        ...usageOf(
          pairs.filter(({ procedureId }) => procedureId === procedure.id),
        ),
      })),
      professionals: professionals.map((professional) => ({
        ...professional,
        ...usageOf(
          pairs.filter(
            ({ professionalId }) => professionalId === professional.id,
          ),
        ),
      })),
      pairs,
      packages: packages.map(({ procedure, ...item }) => ({
        ...item,
        procedureName: procedure.name,
        procedureActive: procedure.active,
      })),
    };
  });
}
