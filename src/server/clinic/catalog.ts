import "server-only";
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

export type Professional = { id: string; name: string; roleLabel: string };

export type Procedure = {
  id: string;
  name: string;
  /** From 10 to 480, in steps of 10. */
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
          where: { professional: { active: true } },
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
