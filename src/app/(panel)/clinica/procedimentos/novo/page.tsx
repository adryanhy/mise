import type { Metadata } from "next";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { getEditableCatalog } from "../../../demo-actions";
import { ProcedureForm } from "../procedure-form";

export const metadata: Metadata = { title: "Novo procedimento | Mise" };

export default async function NewProcedurePage() {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const { professionals } = await getEditableCatalog();
  return (
    <ProcedureForm
      noun={getTerms(store.segment).t("procedimento")}
      professionals={professionals
        .filter(({ active }) => active)
        .map(({ id, name, roleLabel }) => ({
          id,
          name,
          detail: roleLabel,
          futureAppointments: 0,
        }))}
      doneBy={[]}
    />
  );
}
