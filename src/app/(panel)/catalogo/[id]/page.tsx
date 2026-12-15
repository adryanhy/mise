import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { toProductForm } from "@/lib/validation/product-form";
import { getCurrentStore, requireUser } from "@/server/auth";
import { listProducts } from "@/server/catalog/products";
import { ProductEditor } from "../product-editor";

export const metadata: Metadata = { title: "Editar produto | Mise" };

export default async function ProductPage({
  params,
}: PageProps<"/catalogo/[id]">) {
  const user = await requireUser();
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;
  const { id } = await params;
  // Only the products of the store are here, so the id needs no other check.
  const product = (await listProducts(user.id)).find(
    (candidate) => candidate.id === id,
  );
  if (!product) notFound();

  return (
    <>
      <h1 className="text-2xl font-semibold">Editar produto</h1>
      {!product.active && (
        <p className="mt-2 text-sm font-medium text-red-700">
          Este produto está desativado.
        </p>
      )}
      <ProductEditor current={toProductForm(product)} />
    </>
  );
}
