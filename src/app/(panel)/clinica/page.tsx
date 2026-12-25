import type { Metadata } from "next";
import { overtitleClass, titleClass } from "@/components/styles";
import { ThemeChoice } from "@/components/theme-choice";
import { weekHours } from "@/lib/day-text";
import { getEnv } from "@/lib/env";
import { initials } from "@/lib/talk-text";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { getClinicInfo } from "../demo-actions";
import { SignOut } from "../sign-out";
import { groupClass, headingClass, noteClass, Row } from "./list";
import { RestartDemo } from "./restart-demo";

export const metadata: Metadata = { title: "Clínica | Mise" };

export default async function ClinicPage({
  searchParams,
}: PageProps<"/clinica">) {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const [{ salvo }, { clinic, hours, procedures, packages, professionals }] =
    await Promise.all([searchParams, getClinicInfo()]);
  const { t } = getTerms(store.segment);
  // The same rule as the reset, which checks it again.
  const isDemo = store.isDemo && getEnv().DEMO_MODE;
  const address = [clinic.addressLine, clinic.addressDistrict]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-6">
      <h1 className={titleClass}>
        <span className={overtitleClass}>
          {store.name}
          {isDemo && " · dados de exemplo"}
        </span>
        {t("aba_negocio")}
      </h1>

      <section aria-labelledby="knows">
        <h2 id="knows" className={headingClass}>
          O que o agente sabe
        </h2>
        <ul className={groupClass}>
          <Row
            href="/clinica/horarios"
            title="Horários"
            detail={weekHours(hours.weekdays)}
            isSaved={salvo === "horarios"}
          />
          <Row
            href="/clinica/procedimentos"
            title={`${capitalize(t("procedimentos"))} e preços`}
            value={String(procedures.length)}
          />
          <Row
            href="/clinica/pacotes"
            title={`${capitalize(t("pacote"))}s${isDemo ? " (exemplo)" : ""}`}
            value={String(packages.length)}
          />
          <Row title="Endereço" detail={address || "Sem endereço"} isReadOnly />
          <Row
            title="O que o agente não faz"
            detail="Saúde, remarcar e cancelar: com você"
            isReadOnly
          />
        </ul>
        <p className={noteClass}>
          O agente só responde com o que está aqui. Fora disso, ele chama a
          recepção.
        </p>
      </section>

      {professionals.length > 0 && (
        <section aria-labelledby="team">
          <h2 id="team" className={headingClass}>
            Equipe
          </h2>
          <ul className={groupClass}>
            {professionals.map(({ id, name, roleLabel }) => (
              <Row
                key={id}
                title={name}
                detail={roleLabel}
                leading={
                  <span
                    aria-hidden="true"
                    className="grid size-9 flex-none place-items-center rounded-full bg-bg text-cap font-extrabold"
                  >
                    {initials(name)}
                  </span>
                }
              />
            ))}
          </ul>
        </section>
      )}

      <ThemeChoice />

      {isDemo && (
        <section aria-labelledby="demo">
          <h2 id="demo" className={headingClass}>
            Demonstração
          </h2>
          <div className={groupClass}>
            <RestartDemo />
          </div>
        </section>
      )}

      <SignOut className="md:hidden" />
    </div>
  );
}

const capitalize = (text: string) => text[0]!.toUpperCase() + text.slice(1);
