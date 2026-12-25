import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentStore } from "@/server/auth";
import { getClinicInfo } from "../../../demo-actions";
import { PriceEditor } from "./price-editor";

export const metadata: Metadata = { title: "Editar preço | Mise" };

export default async function PricePage({
  params,
}: PageProps<"/clinica/procedimentos/[id]">) {
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;

  const [{ id }, { procedures }] = await Promise.all([params, getClinicInfo()]);
  const procedure = procedures.find((item) => item.id === id);
  // "Recomeçar demo" creates them again, with other ids.
  if (!procedure) redirect("/clinica/procedimentos");
  return <PriceEditor procedure={procedure} />;
}
