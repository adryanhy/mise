import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { getEditableCatalog } from "../../../demo-actions";
import { ProcedureForm } from "../procedure-form";

export const metadata: Metadata = { title: "Editar procedimento | Mise" };

export default async function ProcedurePage({
  params,
}: PageProps<"/clinica/procedimentos/[id]">) {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const [{ id }, { procedures, professionals, pairs }] = await Promise.all([
    params,
    getEditableCatalog(),
  ]);
  const procedure = procedures.find((item) => item.id === id);
  // "Recomeçar demo" creates them again, with other ids.
  if (!procedure) redirect("/clinica/procedimentos");

  const own = pairs.filter(({ procedureId }) => procedureId === id);
  return (
    <ProcedureForm
      noun={getTerms(store.segment).t("procedimento")}
      procedure={procedure}
      professionals={professionals
        .filter(({ active }) => active)
        .map((person) => ({
          id: person.id,
          name: person.name,
          detail: person.roleLabel,
          futureAppointments:
            own.find(({ professionalId }) => professionalId === person.id)
              ?.futureAppointments ?? 0,
        }))}
      doneBy={own
        .filter(({ active }) => active)
        .map(({ professionalId }) => professionalId)}
    />
  );
}
