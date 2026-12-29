import { getTerms } from "@/lib/terms";

export type PackageTerms = ReturnType<typeof packageTerms>;

/** The words of the segment that the form of a package uses. */
export function packageTerms(segment: string) {
  const { t } = getTerms(segment);
  return {
    noun: t("pacote"),
    procedure: t("procedimento"),
    session: t("atendimento"),
    sessions: t("atendimentos"),
  };
}
