import type { Metadata } from "next";
import { getCurrentStore, requireUser } from "@/server/auth";
import { getStoreSettings } from "@/server/store/settings";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Configurações | Mise" };

export default async function SettingsPage() {
  const { id } = await requireUser();
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;

  return (
    <>
      <h1 className="text-2xl font-semibold">Configurações da loja</h1>
      <SettingsForm current={await getStoreSettings(id)} />
    </>
  );
}
