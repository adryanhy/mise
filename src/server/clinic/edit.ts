import "server-only";
import { z } from "zod";
import {
  addressSchema,
  idSchema,
  NO_PACKAGE_PROCEDURE,
  packageSchema,
  procedureSchema,
  professionalSchema,
} from "@/lib/validation/panel";
import {
  getScheduleSettings,
  type ScheduleSettings,
} from "@/server/schedule/settings";
import { lockStore } from "@/server/store/lock";
import { withUserStore, type Tx } from "@/server/with-store";
import {
  getClinic,
  listPackages,
  listProcedures,
  listProfessionals,
  type Clinic,
  type Package,
  type Procedure,
  type Professional,
} from "./catalog";

export type ClinicInfo = {
  clinic: Clinic;
  hours: ScheduleSettings;
  procedures: Procedure[];
  professionals: Professional[];
  packages: Package[];
};

/** `userId` always comes from `requireUser`. */
export async function getClinicInfo(userId: string): Promise<ClinicInfo> {
  const [clinic, hours, procedures, professionals, packages] =
    await Promise.all([
      getClinic(userId),
      getScheduleSettings(userId),
      listProcedures(userId),
      listProfessionals(userId),
      listPackages(userId),
    ]);
  return { clinic, hours, procedures, professionals, packages };
}

/** The first message of each field, under the name that the input has. */
export type FieldErrors = Partial<Record<string, string>>;

type Invalid = { ok: false; error: "INVALID"; fields: FieldErrors };
type NotFound = { ok: false; error: "NOT_FOUND" };

export type CreateResult = { ok: true; id: string } | Invalid;
export type UpdateResult = { ok: true } | Invalid | NotFound;
/** With an appointment, past or future, it can only be deactivated. */
export type DeleteResult =
  { ok: true } | NotFound | { ok: false; error: "HAS_APPOINTMENTS" };

type Pair = { procedureId: string; professionalId: string };

const OK = { ok: true } as const;
const NOT_FOUND: NotFound = { ok: false, error: "NOT_FOUND" };
const HAS_APPOINTMENTS = { ok: false, error: "HAS_APPOINTMENTS" } as const;
const NO_PROCEDURE = invalid({
  procedureIds: "Marque pelo menos 1 procedimento.",
});

function invalid(fields: FieldErrors): Invalid {
  return { ok: false, error: "INVALID", fields };
}

function refused({ issues }: z.ZodError): Invalid {
  const fields: FieldErrors = {};
  for (const { path, message } of issues) {
    fields[String(path[0] ?? "form")] ??= message;
  }
  return invalid(fields);
}

/** Null when every id is one of the store. */
async function unknownProfessionals(
  tx: Tx,
  storeId: string,
  ids: string[],
): Promise<Invalid | null> {
  const found = await tx.professional.count({
    where: { storeId, id: { in: ids } },
  });
  return found === ids.length
    ? null
    : invalid({ professionalIds: "Escolha profissionais da clínica." });
}

async function unknownProcedures(
  tx: Tx,
  storeId: string,
  ids: string[],
): Promise<Invalid | null> {
  const found = await tx.procedure.count({
    where: { storeId, id: { in: ids } },
  });
  return found === ids.length
    ? null
    : invalid({ procedureIds: "Escolha procedimentos da clínica." });
}

/**
 * Leaves only `pairs` active, among those of one procedure or professional. A
 * pair with an appointment cannot be deleted, so it stays, inactive.
 */
async function savePairs(
  tx: Tx,
  storeId: string,
  owner: Partial<Pair>,
  pairs: Pair[],
): Promise<void> {
  const removed = { storeId, ...owner, NOT: { OR: pairs } };
  await tx.procedureProfessional.deleteMany({
    where: { ...removed, appointments: { none: {} } },
  });
  await tx.procedureProfessional.updateMany({
    where: removed,
    data: { active: false },
  });
  await tx.procedureProfessional.updateMany({
    where: { storeId, OR: pairs },
    data: { active: true },
  });
  await tx.procedureProfessional.createMany({
    data: pairs.map((pair) => ({ storeId, ...pair })),
    skipDuplicates: true,
  });
}

/**
 * `userId` always comes from `requireUser`, here and in the functions below. The
 * agent reads the catalog in each answer, so the next one has the change.
 */
export async function createProcedure(
  userId: string,
  input: unknown,
): Promise<CreateResult> {
  const parsed = procedureSchema.safeParse(input);
  if (!parsed.success) return refused(parsed.error);
  const { price, professionalIds, ...data } = parsed.data;

  return withUserStore<CreateResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const unknown = await unknownProfessionals(tx, storeId, professionalIds);
    if (unknown) return unknown;
    const { id } = await tx.procedure.create({
      data: { storeId, ...data, priceCents: price },
      select: { id: true },
    });
    await savePairs(
      tx,
      storeId,
      { procedureId: id },
      professionalIds.map((professionalId) => ({
        procedureId: id,
        professionalId,
      })),
    );
    return { ok: true, id };
  });
}

/**
 * Changes only the fields that came. Another duration does not move the
 * appointments that already exist.
 */
export async function updateProcedure(
  userId: string,
  procedureId: unknown,
  input: unknown,
): Promise<UpdateResult> {
  const procedure = idSchema.safeParse(procedureId);
  if (!procedure.success) return NOT_FOUND;
  const parsed = procedureSchema.partial().safeParse(input);
  if (!parsed.success) return refused(parsed.error);
  const id = procedure.data;
  const { price, professionalIds, ...data } = parsed.data;

  return withUserStore<UpdateResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const where = { id, storeId };
    if (!(await tx.procedure.count({ where }))) return NOT_FOUND;
    if (professionalIds) {
      const unknown = await unknownProfessionals(tx, storeId, professionalIds);
      if (unknown) return unknown;
      await savePairs(
        tx,
        storeId,
        { procedureId: id },
        professionalIds.map((professionalId) => ({
          procedureId: id,
          professionalId,
        })),
      );
    }
    await tx.procedure.updateMany({
      where,
      data: { ...data, priceCents: price },
    });
    return OK;
  });
}

/** Always possible. The appointments stay as they are. */
export async function setProcedureActive(
  userId: string,
  procedureId: unknown,
  active: boolean,
): Promise<UpdateResult> {
  const id = idSchema.safeParse(procedureId);
  if (!id.success) return NOT_FOUND;
  const isActive = z.boolean().safeParse(active);
  if (!isActive.success) return invalid({});

  return withUserStore<UpdateResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const { count } = await tx.procedure.updateMany({
      where: { id: id.data, storeId },
      data: { active: isActive.data },
    });
    return count ? OK : NOT_FOUND;
  });
}

/** Its packages go with it. */
export async function deleteProcedure(
  userId: string,
  procedureId: unknown,
): Promise<DeleteResult> {
  const id = idSchema.safeParse(procedureId);
  if (!id.success) return NOT_FOUND;

  return withUserStore<DeleteResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const own = { storeId, procedureId: id.data };
    if (await tx.appointment.count({ where: own })) return HAS_APPOINTMENTS;
    await tx.package.deleteMany({ where: own });
    await tx.procedureProfessional.deleteMany({ where: own });
    const { count } = await tx.procedure.deleteMany({
      where: { id: id.data, storeId },
    });
    return count ? OK : NOT_FOUND;
  });
}

export async function createProfessional(
  userId: string,
  input: unknown,
): Promise<CreateResult> {
  const parsed = professionalSchema.safeParse(input);
  if (!parsed.success) return refused(parsed.error);
  const { procedureIds, ...data } = parsed.data;
  if (!procedureIds.length) return NO_PROCEDURE;

  return withUserStore<CreateResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const unknown = await unknownProcedures(tx, storeId, procedureIds);
    if (unknown) return unknown;
    const { id } = await tx.professional.create({
      data: { storeId, ...data },
      select: { id: true },
    });
    await savePairs(
      tx,
      storeId,
      { professionalId: id },
      procedureIds.map((procedureId) => ({ procedureId, professionalId: id })),
    );
    return { ok: true, id };
  });
}

/** Someone inactive can be left without any procedure. */
export async function updateProfessional(
  userId: string,
  professionalId: unknown,
  input: unknown,
): Promise<UpdateResult> {
  const professional = idSchema.safeParse(professionalId);
  if (!professional.success) return NOT_FOUND;
  const parsed = professionalSchema.safeParse(input);
  if (!parsed.success) return refused(parsed.error);
  const id = professional.data;
  const { procedureIds, ...data } = parsed.data;

  return withUserStore<UpdateResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const where = { id, storeId };
    const current = await tx.professional.findFirst({
      where,
      select: { active: true },
    });
    if (!current) return NOT_FOUND;
    if (current.active && !procedureIds.length) return NO_PROCEDURE;
    const unknown = await unknownProcedures(tx, storeId, procedureIds);
    if (unknown) return unknown;
    await savePairs(
      tx,
      storeId,
      { professionalId: id },
      procedureIds.map((procedureId) => ({ procedureId, professionalId: id })),
    );
    await tx.professional.updateMany({ where, data });
    return OK;
  });
}

/** Coming back needs a procedure. Leaving is always possible. */
export async function setProfessionalActive(
  userId: string,
  professionalId: unknown,
  active: boolean,
): Promise<UpdateResult> {
  const id = idSchema.safeParse(professionalId);
  if (!id.success) return NOT_FOUND;
  const isActive = z.boolean().safeParse(active);
  if (!isActive.success) return invalid({});

  return withUserStore<UpdateResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const where = { id: id.data, storeId };
    const current = await tx.professional.findFirst({
      where,
      select: { procedures: { where: { active: true }, take: 1 } },
    });
    if (!current) return NOT_FOUND;
    if (isActive.data && !current.procedures.length) return NO_PROCEDURE;
    await tx.professional.updateMany({
      where,
      data: { active: isActive.data },
    });
    return OK;
  });
}

export async function deleteProfessional(
  userId: string,
  professionalId: unknown,
): Promise<DeleteResult> {
  const id = idSchema.safeParse(professionalId);
  if (!id.success) return NOT_FOUND;

  return withUserStore<DeleteResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const own = { storeId, professionalId: id.data };
    if (await tx.appointment.count({ where: own })) return HAS_APPOINTMENTS;
    await tx.procedureProfessional.deleteMany({ where: own });
    const { count } = await tx.professional.deleteMany({
      where: { id: id.data, storeId },
    });
    return count ? OK : NOT_FOUND;
  });
}

/** The procedure of a package must be active, in the same store. */
async function refusedProcedure(
  tx: Tx,
  storeId: string,
  id: string,
): Promise<Invalid | null> {
  const found = await tx.procedure.findFirst({
    where: { id, storeId },
    select: { active: true },
  });
  if (found?.active) return null;
  return invalid({
    procedureId: found
      ? "Esse procedimento foi desativado. Escolha outro."
      : NO_PACKAGE_PROCEDURE,
  });
}

export async function createPackage(
  userId: string,
  input: unknown,
): Promise<CreateResult> {
  const parsed = packageSchema.safeParse(input);
  if (!parsed.success) return refused(parsed.error);
  const { price, ...data } = parsed.data;

  return withUserStore<CreateResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const refusal = await refusedProcedure(tx, storeId, data.procedureId);
    if (refusal) return refusal;
    const { id } = await tx.package.create({
      data: { storeId, ...data, priceCents: price },
      select: { id: true },
    });
    return { ok: true, id };
  });
}

export async function updatePackage(
  userId: string,
  packageId: unknown,
  input: unknown,
): Promise<UpdateResult> {
  const id = idSchema.safeParse(packageId);
  if (!id.success) return NOT_FOUND;
  const parsed = packageSchema.safeParse(input);
  if (!parsed.success) return refused(parsed.error);
  const { price, ...data } = parsed.data;

  return withUserStore<UpdateResult>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const where = { id: id.data, storeId };
    if (!(await tx.package.count({ where }))) return NOT_FOUND;
    const refusal = await refusedProcedure(tx, storeId, data.procedureId);
    if (refusal) return refusal;
    await tx.package.updateMany({
      where,
      data: { ...data, priceCents: price },
    });
    return OK;
  });
}

/** No appointment points to a package, so this is always possible. */
export async function deletePackage(
  userId: string,
  packageId: unknown,
): Promise<{ ok: true } | NotFound> {
  const id = idSchema.safeParse(packageId);
  if (!id.success) return NOT_FOUND;

  return withUserStore<{ ok: true } | NotFound>(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const { count } = await tx.package.deleteMany({
      where: { id: id.data, storeId },
    });
    return count ? OK : NOT_FOUND;
  });
}

export async function updateAddress(
  userId: string,
  input: unknown,
): Promise<{ ok: true } | Invalid> {
  const parsed = addressSchema.safeParse(input);
  if (!parsed.success) return refused(parsed.error);

  return withUserStore(userId, async (tx, storeId) => {
    await lockStore(tx, storeId);
    const { updatedAt } = await tx.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { updatedAt: true },
    });
    await tx.store.update({
      where: { id: storeId },
      // The other settings keep their version, so a tab open on them still saves.
      data: { ...parsed.data, updatedAt },
    });
    return OK;
  });
}
