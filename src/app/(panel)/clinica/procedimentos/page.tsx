import type { Metadata } from "next";
import { EmptyState } from "@/components/screen-state";
import { formatCents } from "@/lib/money";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { getClinicInfo } from "../../demo-actions";
import { BackTitle } from "../back-title";
import { groupClass, noteClass, Row } from "../list";

export const metadata: Metadata = { title: "Preços | Mise" };

export default async function PricesPage({
  searchParams,
}: PageProps<"/clinica/procedimentos">) {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const [{ salvo }, { procedures }] = await Promise.all([
    searchParams,
    getClinicInfo(),
  ]);
  const { t } = getTerms(store.segment);
  const name = t("procedimentos");

  return (
    <>
      <BackTitle
        href="/clinica"
        title={`${name[0]!.toUpperCase()}${name.slice(1)} e preços`}
      />
      {procedures.length > 0 ? (
        <>
          <ul className={`mt-4 ${groupClass}`}>
            {procedures.map((item) => (
              <Row
                key={item.id}
                href={`/clinica/procedimentos/${item.id}`}
                title={item.name}
                detail={`${item.durationMin} min`}
                value={`R$ ${formatCents(item.priceCents)}`}
                isSaved={salvo === item.id}
              />
            ))}
          </ul>
          <p className={noteClass}>O agente responde com estes valores.</p>
        </>
      ) : (
        <EmptyState
          icon="document"
          title={`Nenhum ${t("procedimento")} ainda`}
          text="Sem preços, o agente chama a recepção quando perguntarem."
        />
      )}
    </>
  );
}
