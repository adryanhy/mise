import type { Metadata } from "next";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { getEditableCatalog } from "../../../demo-actions";
import { ProfessionalForm } from "../professional-form";

export const metadata: Metadata = { title: "Novo profissional | Mise" };

export default async function NewProfessionalPage() {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const { t } = getTerms(store.segment);
  const { procedures } = await getEditableCatalog();
  return (
    <ProfessionalForm
      noun={t("profissional")}
      procedureTerms={{ one: t("procedimento"), many: t("procedimentos") }}
      procedures={procedures.filter(({ active }) => active)}
      pairs={[]}
    />
  );
}
