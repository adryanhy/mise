import type { Metadata } from "next";
import { toScheduleForm } from "@/lib/validation/schedule-form";
import { getCurrentStore } from "@/server/auth";
import { getClinicInfo } from "../../demo-actions";
import { HoursEditor } from "./hours-editor";

export const metadata: Metadata = { title: "Horários | Mise" };

export default async function HoursPage() {
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;
  const { hours } = await getClinicInfo();
  return <HoursEditor current={toScheduleForm(hours)} />;
}
