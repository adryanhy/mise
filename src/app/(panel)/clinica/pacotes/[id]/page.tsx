import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentStore } from "@/server/auth";
import { getEditableCatalog } from "../../../demo-actions";
import { PackageForm } from "../package-form";
import { packageTerms } from "../terms";

export const metadata: Metadata = { title: "Editar pacote | Mise" };

export default async function PackagePage({
  params,
}: PageProps<"/clinica/pacotes/[id]">) {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const [{ id }, { procedures, packages }] = await Promise.all([
    params,
    getEditableCatalog(),
  ]);
  const item = packages.find((other) => other.id === id);
  // "Recomeçar demo" creates them again, with other ids.
  if (!item) redirect("/clinica/pacotes");

  return (
    <PackageForm
      terms={packageTerms(store.segment)}
      item={item}
      // The one that it has now is there too, but it cannot be chosen again.
      procedures={procedures.filter(
        ({ id, active }) => active || id === item.procedureId,
      )}
    />
  );
}
