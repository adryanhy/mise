import type { Metadata } from "next";
import { businessNow } from "@/lib/business-date";
import {
  formatBusinessDate,
  MODE_UNITS,
  takesOrders,
  toScheduleForm,
} from "@/lib/validation/schedule-form";
import { getCurrentStore, requireUser } from "@/server/auth";
import {
  getScheduleSettings,
  listOverLimitDates,
} from "@/server/schedule/settings";
import { Exceptions } from "./exceptions";
import { ScheduleEditor } from "./schedule-editor";

export const metadata: Metadata = { title: "Capacidade e horários | Mise" };

export default async function CapacityPage() {
  const { id } = await requireUser();
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;
  const now = new Date();
  const [settings, overLimit] = await Promise.all([
    getScheduleSettings(id, now),
    listOverLimitDates(id, now),
  ]);
  const [one, many] = MODE_UNITS[settings.capacityMode];

  return (
    <>
      <h1 className="text-2xl font-semibold">Capacidade e horários</h1>
      {!takesOrders(settings.weekdays, settings.exceptions) && (
        <p className="mt-4 rounded-lg border border-amber-700 bg-amber-50 p-4 text-base">
          O bot ainda não aceita encomendas: nenhum dia tem limite e horário.
          Preencha pelo menos um dia da semana abaixo.
        </p>
      )}
      {overLimit.length > 0 && (
        <section
          aria-labelledby="over-limit"
          className="mt-4 rounded-lg border border-amber-700 bg-amber-50 p-4 text-base"
        >
          <h2 id="over-limit" className="font-semibold">
            Datas com mais encomendas que o limite
          </h2>
          <p className="mt-1">
            Nenhuma encomenda será cancelada. Esses dias só não aceitam novas.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {overLimit.map(({ date, used, capacity }) => (
              <li key={date}>
                {formatBusinessDate(date)}: {used} {used === 1 ? one : many}{" "}
                para limite {capacity}
              </li>
            ))}
          </ul>
        </section>
      )}
      <ScheduleEditor current={toScheduleForm(settings)} />
      <Exceptions
        exceptions={settings.exceptions}
        weekdays={settings.weekdays}
        capacityMode={settings.capacityMode}
        today={businessNow(now).date}
      />
    </>
  );
}
