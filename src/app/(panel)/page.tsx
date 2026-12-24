import { EmptyState } from "@/components/screen-state";
import { titleClass } from "@/components/styles";
import { getCurrentStore } from "@/server/auth";

export default async function PanelPage() {
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;

  return (
    <>
      <h1 className={titleClass}>Agenda</h1>
      <EmptyState icon="calendar" title="Em construção" />
    </>
  );
}
