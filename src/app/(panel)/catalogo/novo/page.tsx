import type { Metadata } from "next";
import { EMPTY_PRODUCT } from "@/lib/validation/product-form";
import { getCurrentStore, requireUser } from "@/server/auth";
import { ProductEditor } from "../product-editor";

export const metadata: Metadata = { title: "Novo produto | Mise" };

export default async function NewProductPage() {
  await requireUser();
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;

  return (
    <>
      <h1 className="text-2xl font-semibold">Novo produto</h1>
      <ProductEditor current={EMPTY_PRODUCT} />
    </>
  );
}
