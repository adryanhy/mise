import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { getEditableCatalog } from "../../../demo-actions";
import { ProfessionalForm } from "../professional-form";

export const metadata: Metadata = { title: "Editar profissional | Mise" };

export default async function ProfessionalPage({
  params,
}: PageProps<"/clinica/profissionais/[id]">) {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const [{ id }, { procedures, professionals, pairs }] = await Promise.all([
    params,
    getEditableCatalog(),
  ]);
  const professional = professionals.find((item) => item.id === id);
  // "Recomeçar demo" creates them again, with other ids.
  if (!professional) redirect("/clinica/profissionais");

  const { t } = getTerms(store.segment);
  return (
    <ProfessionalForm
      noun={t("profissional")}
      procedureTerms={{ one: t("procedimento"), many: t("procedimentos") }}
      professional={professional}
      procedures={procedures.filter(({ active }) => active)}
      pairs={pairs.filter(({ professionalId }) => professionalId === id)}
    />
  );
}
