import type { Metadata } from "next";
import { EmptyState } from "@/components/screen-state";
import { capitalize } from "@/lib/capitalize";
import { formatCents } from "@/lib/money";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { getEditableCatalog } from "../../demo-actions";
import { BackTitle } from "../back-title";
import { groupClass, InactiveList, noteClass, Row } from "../list";
import { NewLink } from "../new-link";

export const metadata: Metadata = { title: "Procedimentos | Mise" };

const LIST = "/clinica/procedimentos";

export default async function ProceduresPage({
  searchParams,
}: PageProps<"/clinica/procedimentos">) {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const [{ salvo }, { procedures }] = await Promise.all([
    searchParams,
    getEditableCatalog(),
  ]);
  const { t } = getTerms(store.segment);
  const title = t("procedimentos");
  const noun = t("procedimento");
  const newItem = { href: `${LIST}/novo`, label: `Novo ${noun}` };
  const active = procedures.filter((item) => item.active);
  const inactive = procedures.filter((item) => !item.active);

  const row = (item: (typeof procedures)[number]) => (
    <Row
      key={item.id}
      href={`${LIST}/${item.id}`}
      title={item.name}
      detail={`${item.active ? "" : "Desativado · "}${item.durationMin} min`}
      value={`R$ ${formatCents(item.priceCents)}`}
      isSaved={salvo === item.id}
      isOff={!item.active}
    />
  );

  return (
    <>
      <BackTitle
        href="/clinica"
        title={`${capitalize(title)} e preços`}
        action={active.length > 0 && <NewLink {...newItem} isSmall />}
      />
      {active.length > 0 ? (
        <>
          <ul className={`mt-4 ${groupClass}`}>{active.map(row)}</ul>
          <p className={noteClass}>O agente responde com estes valores.</p>
        </>
      ) : (
        <EmptyState
          icon="document"
          title={`Nenhum ${noun} ${inactive.length ? "ativo" : "ainda"}`}
          text="Sem preços, o agente chama a recepção quando perguntarem."
          action={<NewLink {...newItem} />}
        />
      )}
      <InactiveList count={inactive.length}>{inactive.map(row)}</InactiveList>
    </>
  );
}
