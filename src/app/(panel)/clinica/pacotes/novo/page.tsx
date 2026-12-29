import type { Metadata } from "next";
import { getCurrentStore } from "@/server/auth";
import { getEditableCatalog } from "../../../demo-actions";
import { PackageForm } from "../package-form";
import { packageTerms } from "../terms";

export const metadata: Metadata = { title: "Novo pacote | Mise" };

export default async function NewPackagePage() {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const { procedures } = await getEditableCatalog();
  return (
    <PackageForm
      terms={packageTerms(store.segment)}
      procedures={procedures.filter(({ active }) => active)}
    />
  );
}
