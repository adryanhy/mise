import type { Metadata } from "next";
import { EmptyState } from "@/components/screen-state";
import { capitalize } from "@/lib/capitalize";
import { initials } from "@/lib/talk-text";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { getEditableCatalog } from "../../demo-actions";
import { BackTitle } from "../back-title";
import { groupClass, InactiveList, noteClass, Row } from "../list";
import { NewLink } from "../new-link";

export const metadata: Metadata = { title: "Profissionais | Mise" };

const LIST = "/clinica/profissionais";

export default async function ProfessionalsPage({
  searchParams,
}: PageProps<"/clinica/profissionais">) {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const [{ salvo }, { procedures, professionals, pairs }] = await Promise.all([
    searchParams,
    getEditableCatalog(),
  ]);
  const { t } = getTerms(store.segment);
  const noun = t("profissional");
  const newItem = { href: `${LIST}/novo`, label: `Novo ${noun}` };
  const active = professionals.filter((item) => item.active);
  const inactive = professionals.filter((item) => !item.active);
  const offered = new Set(
    procedures.filter((item) => item.active).map(({ id }) => id),
  );

  const row = ({ id, name, roleLabel, active }: (typeof professionals)[0]) => {
    // Only what the agent offers with this person.
    const count = pairs.filter(
      (pair) =>
        pair.professionalId === id &&
        pair.active &&
        offered.has(pair.procedureId),
    ).length;
    const procedureCount =
      count > 0 &&
      `${count} ${t(count === 1 ? "procedimento" : "procedimentos")}`;
    return (
      <Row
        key={id}
        href={`${LIST}/${id}`}
        title={name}
        detail={[!active && "Desativado", roleLabel, active && procedureCount]
          .filter(Boolean)
          .join(" · ")}
        warning={active && !count && `Sem ${t("procedimento")}`}
        isSaved={salvo === id}
        isOff={!active}
        leading={
          <span
            aria-hidden="true"
            className="grid size-9 flex-none place-items-center rounded-full bg-bg text-cap font-extrabold"
          >
            {initials(name)}
          </span>
        }
      />
    );
  };

  return (
    <>
      <BackTitle
        href="/clinica"
        title={capitalize(t("profissionais"))}
        action={active.length > 0 && <NewLink {...newItem} isSmall />}
      />
      {active.length > 0 ? (
        <>
          <ul className={`mt-4 ${groupClass}`}>{active.map(row)}</ul>
          <p className={noteClass}>
            O agente só oferece horários de quem está aqui.
          </p>
        </>
      ) : (
        <EmptyState
          icon="person"
          title={`Nenhum ${noun} ${inactive.length ? "ativo" : "ainda"}`}
          text={`Sem ${noun}, o agente não oferece horários.`}
          action={<NewLink {...newItem} />}
        />
      )}
      <InactiveList count={inactive.length}>{inactive.map(row)}</InactiveList>
    </>
  );
}
