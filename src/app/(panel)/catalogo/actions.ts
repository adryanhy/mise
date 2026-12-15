"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  readProductForm,
  toProductFormErrors,
  toProductInput,
  type ProductForm,
  type ProductFormErrors,
} from "@/lib/validation/product-form";
import { requireUser } from "@/server/auth";
import {
  createProduct,
  setProductActive,
  updateProduct,
} from "@/server/catalog/products";

export type SaveProductState =
  | { status: "conflict"; values: ProductForm }
  | { status: "invalid"; values: ProductForm; errors: ProductFormErrors }
  | null;

/** Creates a product, or changes the one whose id is in the form. */
export async function saveProduct(
  _previous: SaveProductState,
  formData: FormData,
): Promise<SaveProductState> {
  const { id: userId } = await requireUser();
  const values = readProductForm(formData);
  // The server validates it: the browser can send any text.
  const input = toProductInput(values);
  const result = values.id
    ? await updateProduct(userId, input as Parameters<typeof updateProduct>[1])
    : await createProduct(userId, input);

  if (result.ok) {
    revalidatePath("/catalogo");
    redirect("/catalogo?salvo=1");
  }

  const invalid = (errors: ProductFormErrors): SaveProductState => ({
    status: "invalid",
    values,
    errors,
  });
  switch (result.reason) {
    case "INVALID":
      return invalid(toProductFormErrors(result.issues));
    case "DUPLICATE_NAME":
      return invalid({
        name: "Já existe um produto com este nome. Ele pode estar desativado.",
      });
    case "DUPLICATE_VARIANT_NAME":
      return invalid({ form: "Há duas variações com o mesmo nome." });
    case "NOT_FOUND":
      return invalid({ form: "Este produto não existe." });
    // In both, the form is older than the product.
    case "CONFLICT":
    case "UNKNOWN_VARIANT":
      return { status: "conflict", values };
  }
}

export type SetActiveState =
  { status: "saved"; active: boolean } | { status: "refused" } | null;

export async function setActive(
  _previous: SetActiveState,
  formData: FormData,
): Promise<SetActiveState> {
  const { id: userId } = await requireUser();
  const active = formData.get("active") === "true";
  const result = await setProductActive(userId, {
    id: String(formData.get("id")),
    updatedAt: String(formData.get("updatedAt")),
    active,
  });

  // After a refusal too: the list on the screen is older than the product.
  revalidatePath("/catalogo");
  return result.ok ? { status: "saved", active } : { status: "refused" };
}
