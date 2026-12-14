import { getCurrentStore } from "@/server/auth";

export default async function PanelPage() {
  const store = await getCurrentStore();
  // The layout explains that the access is not granted yet.
  if (!store) return null;

  return (
    <>
      <h1 className="text-2xl font-semibold">Painel</h1>
      <p className="mt-2 wrap-break-word">Você está na loja {store.name}.</p>
    </>
  );
}
