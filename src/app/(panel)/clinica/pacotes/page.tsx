import type { Metadata } from "next";
import { EmptyState } from "@/components/screen-state";
import { formatCents } from "@/lib/money";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { getClinicInfo } from "../../demo-actions";
import { BackTitle } from "../back-title";
import { groupClass, noteClass, Row } from "../list";

export const metadata: Metadata = { title: "Pacotes | Mise" };

export default async function PackagesPage() {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  const { packages } = await getClinicInfo();
  const { t } = getTerms(store.segment);
  const name = t("pacote");

  return (
    <>
      <BackTitle
        href="/clinica"
        title={`${name[0]!.toUpperCase()}${name.slice(1)}s`}
      />
      {packages.length > 0 ? (
        <>
          <ul className={`mt-4 ${groupClass}`}>
            {packages.map((item) => (
              <Row
                key={item.id}
                title={item.name}
                detail={`${item.sessionsTotal} ${t("atendimentos")}`}
                value={`R$ ${formatCents(item.priceCents)}`}
              />
            ))}
          </ul>
          <p className={noteClass}>
            Só leitura. O agente responde com estes valores.
          </p>
        </>
      ) : (
        <EmptyState icon="document" title={`Nenhum ${name} ainda`} />
      )}
    </>
  );
}
