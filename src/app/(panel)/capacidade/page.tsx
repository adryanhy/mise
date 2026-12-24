import type { Metadata } from "next";
import { titleClass } from "@/components/styles";
import { isOpen, toScheduleForm } from "@/lib/validation/schedule-form";
import { getCurrentStore, requireUser } from "@/server/auth";
import { getScheduleSettings } from "@/server/schedule/settings";
import { ScheduleEditor } from "./schedule-editor";

export const metadata: Metadata = { title: "Horários | Mise" };

export default async function SchedulePage() {
  const { id } = await requireUser();
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;
  const current = toScheduleForm(await getScheduleSettings(id));

  return (
    <>
      <h1 className={titleClass}>Horários</h1>
      {!current.weekdays.some(isOpen) && (
        <p className="mt-4 rounded-item bg-pend-bg p-4 text-pend-ink">
          Nenhum dia tem horário de atendimento. Preencha pelo menos um dia da
          semana abaixo.
        </p>
      )}
      <ScheduleEditor current={current} />
    </>
  );
}
