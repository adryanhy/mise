import type { Metadata } from "next";
import { getCurrentStore } from "@/server/auth";
import { getClinicInfo } from "../../demo-actions";
import { AddressForm } from "./address-form";

export const metadata: Metadata = { title: "Endereço | Mise" };

export default async function AddressPage() {
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;
  const { clinic } = await getClinicInfo();
  return <AddressForm clinic={clinic} />;
}
