import { Brand } from "@/components/brand";
import { EmptyState } from "@/components/screen-state";
import { Tabs } from "@/components/tabs";
import { ToastProvider } from "@/components/toast";
import { getTerms } from "@/lib/terms";
import { getCurrentStore } from "@/server/auth";
import { SignOut } from "./sign-out";

export default async function PanelLayout({ children }: LayoutProps<"/">) {
  const store = await getCurrentStore();
  if (!store) {
    return (
      <main>
        <EmptyState
          icon="info"
          title="Seu acesso ainda não está liberado"
          action={<SignOut />}
        />
      </main>
    );
  }

  return (
    <ToastProvider>
      {/* On the phone only the bar of tabs shows, and each screen has its title. */}
      <header className="flex items-center gap-4 md:border-b md:border-line md:px-6 md:py-2">
        <div className="hidden md:block">
          <Brand />
        </div>
        <Tabs clinicLabel={getTerms(store.segment).t("aba_negocio")} />
        <span className="hidden min-w-0 flex-1 truncate text-right text-sm font-semibold text-muted md:block">
          {store.name}
        </span>
        <SignOut className="hidden md:grid" />
      </header>
      {/* The space at the bottom is for the floating bar. */}
      <main className="mx-auto max-w-3xl px-4 pt-6 pb-28 md:py-8">
        {children}
      </main>
    </ToastProvider>
  );
}
