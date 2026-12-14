import type { Metadata } from "next";
import { formatCents } from "@/lib/money";
import { getCurrentStore, requireUser } from "@/server/auth";
import { getStoreSettings } from "@/server/store/settings";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Configurações | Mise" };

export default async function SettingsPage() {
  const { id } = await requireUser();
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;
  const settings = await getStoreSettings(id);

  return (
    <>
      <h1 className="text-2xl font-semibold">Configurações da loja</h1>
      <SettingsForm
        current={{
          name: settings.name,
          pixKeyType: settings.pixKeyType ?? "",
          pixKey: settings.pixKey ?? "",
          deposit: formatCents(settings.depositBps).replace(/,00$/, ""),
          deliveryFee:
            settings.deliveryFeeCents === null
              ? ""
              : formatCents(settings.deliveryFeeCents),
          cancellationPolicy: settings.cancellationPolicy ?? "",
          updatedAt: settings.updatedAt,
        }}
      />
    </>
  );
}
