import type { Metadata } from "next";
import { businessNow } from "@/lib/business-date";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { getClinicInfo, getDayAgenda } from "../demo-actions";
import { BookingForm } from "./booking-form";

export const metadata: Metadata = { title: "Novo agendamento | Mise" };

/** `data` and `hora` come from the agenda, and only choose what is marked. */
export default async function BookingPage({
  searchParams,
}: PageProps<"/agendar">) {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const { data, hora } = await searchParams;
  const today = businessNow(new Date()).date;
  const [{ procedures, professionals }, agenda] = await Promise.all([
    getClinicInfo(),
    getDayAgenda(today),
  ]);
  const openDays = agenda.ok ? agenda.openDays : [];
  const { t } = getTerms(store.segment);

  return (
    <BookingForm
      openDays={openDays}
      firstDate={openDays.find((day) => day === data) ?? openDays[0] ?? today}
      firstTime={typeof hora === "string" ? hora : null}
      // Nobody can book what nobody does.
      procedures={procedures.filter((item) => item.professionalIds.length > 0)}
      professionals={professionals}
      terms={{
        client: t("cliente"),
        theClient: t("cliente_artigo"),
        newClient: t("nova_cliente"),
        procedure: t("procedimento"),
        procedures: t("procedimentos"),
        professional: t("profissional"),
      }}
    />
  );
}
