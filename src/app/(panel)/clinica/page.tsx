import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { titleClass } from "@/components/styles";
import { ThemeChoice } from "@/components/theme-choice";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { SignOut } from "../sign-out";

export const metadata: Metadata = { title: "Clínica | Mise" };

const pages = [
  ["/capacidade", "Horários"],
  ["/configuracoes", "Configurações"],
] as const;

export default async function ClinicPage() {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  return (
    <div className="space-y-6">
      <h1 className={titleClass}>
        <span className="mb-1.5 block font-sans text-[0.9375rem] leading-normal font-semibold tracking-normal text-muted">
          {store.name}
        </span>
        {getTerms(store.segment).t("aba_negocio")}
      </h1>
      <ul className="divide-y divide-line rounded-block bg-surface-2">
        {pages.map(([href, label]) => (
          <li key={href}>
            <Link
              href={href}
              className="flex min-h-14 items-center justify-between gap-[12px] rounded-block px-[16px] py-2.5 font-bold"
            >
              {label}
              <Icon name="chevron" className="size-4.5 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
      <ThemeChoice />
      <SignOut className="md:hidden" />
    </div>
  );
}
