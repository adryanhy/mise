import "server-only";
import { idSchema, priceSchema } from "@/lib/validation/panel";
import {
  getScheduleSettings,
  type ScheduleSettings,
} from "@/server/schedule/settings";
import { withUserStore } from "@/server/with-store";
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

export type UpdatePriceResult =
  | { ok: true; priceCents: number }
  | { ok: false; error: "INVALID" | "NOT_FOUND" };

/** `userId` always comes from `requireUser`, here and in the function below. */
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

/** The agent reads the price in each answer, so the next one has the new price. */
export async function updatePrice(
  userId: string,
  procedureId: unknown,
  price: unknown,
): Promise<UpdatePriceResult> {
  const id = idSchema.safeParse(procedureId);
  if (!id.success) return { ok: false, error: "NOT_FOUND" };
  const priceCents = priceSchema.safeParse(price);
  if (!priceCents.success) return { ok: false, error: "INVALID" };
  const { count } = await withUserStore(userId, (tx, storeId) =>
    tx.procedure.updateMany({
      where: { id: id.data, storeId, active: true },
      data: { priceCents: priceCents.data },
    }),
  );
  return count === 1
    ? { ok: true, priceCents: priceCents.data }
    : { ok: false, error: "NOT_FOUND" };
}
