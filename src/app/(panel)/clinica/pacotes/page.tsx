import type { Metadata } from "next";
import { EmptyState } from "@/components/screen-state";
import { capitalize } from "@/lib/capitalize";
import { formatCents } from "@/lib/money";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { getEditableCatalog } from "../../demo-actions";
import { BackTitle } from "../back-title";
import { groupClass, noteClass, Row } from "../list";
import { NewLink } from "../new-link";

export const metadata: Metadata = { title: "Pacotes | Mise" };

const LIST = "/clinica/pacotes";

export default async function PackagesPage({
  searchParams,
}: PageProps<"/clinica/pacotes">) {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const [{ salvo }, { packages }] = await Promise.all([
    searchParams,
    getEditableCatalog(),
  ]);
  const { t } = getTerms(store.segment);
  const noun = t("pacote");
  const sessions = t("atendimentos");
  const newItem = { href: `${LIST}/novo`, label: `Novo ${noun}` };

  return (
    <>
      <BackTitle
        href="/clinica"
        title={`${capitalize(noun)}s`}
        action={packages.length > 0 && <NewLink {...newItem} isSmall />}
      />
      {packages.length > 0 ? (
        <>
          <ul className={`mt-4 ${groupClass}`}>
            {packages.map((item) => (
              <Row
                key={item.id}
                href={`${LIST}/${item.id}`}
                title={item.name}
                detail={`${item.procedureName} · ${item.sessionsTotal} ${sessions}`}
                // The agent does not answer about it.
                warning={
                  !item.procedureActive &&
                  `${capitalize(t("procedimento"))} desativado`
                }
                value={`R$ ${formatCents(item.priceCents)}`}
                isSaved={salvo === item.id}
              />
            ))}
          </ul>
          <p className={noteClass}>
            O agente informa preço e {sessions} quando perguntam. Ele não vende
            nem controla as {sessions}.
          </p>
        </>
      ) : (
        <EmptyState
          icon="document"
          title={`Nenhum ${noun} ainda`}
          text={`Crie um ${noun} para o agente informar preço e ${sessions}.`}
          action={<NewLink {...newItem} />}
        />
      )}
    </>
  );
}
