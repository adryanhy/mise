import { formatCents, parseCents } from "../money";
import { MAX_VARIANTS } from "./product";

/** What the user typed, as text. */
export type ProductForm = {
  /** Blank in a new product. */
  id: string;
  updatedAt: string;
  name: string;
  description: string;
  leadDays: string;
  allowsDelivery: boolean;
  agendaWeight: string;
  variants: VariantForm[];
};

/** The id is blank in a new variant. */
export type VariantForm = { id: string; name: string; price: string };

/**
 * One message for each field of the form: "name" or "variants.0.price". The key
 * "form" has the problem that no field can show.
 */
export type ProductFormErrors = Record<string, string>;

export const EMPTY_VARIANT: VariantForm = { id: "", name: "", price: "" };

export const EMPTY_PRODUCT: ProductForm = {
  id: "",
  updatedAt: "",
  name: "",
  description: "",
  leadDays: "",
  allowsDelivery: false,
  agendaWeight: "1",
  variants: [EMPTY_VARIANT],
};

type Product = {
  id: string;
  updatedAt: Date;
  name: string;
  description: string | null;
  leadDays: number;
  allowsDelivery: boolean;
  agendaWeight: number;
  variants: { id: string; name: string | null; priceCents: number }[];
};

export function toProductForm(product: Product): ProductForm {
  const variants = product.variants.map(({ id, name, priceCents }) => ({
    id,
    name: name ?? "",
    price: formatCents(priceCents),
  }));
  return {
    id: product.id,
    updatedAt: product.updatedAt.toISOString(),
    name: product.name,
    description: product.description ?? "",
    leadDays: String(product.leadDays),
    allowsDelivery: product.allowsDelivery,
    agendaWeight: String(product.agendaWeight),
    variants: variants.length > 0 ? variants : [EMPTY_VARIANT],
  };
}

const asText = (value: FormDataEntryValue | null | undefined) =>
  typeof value === "string" ? value : "";

export function readProductForm(formData: FormData): ProductForm {
  const read = (field: string) => asText(formData.get(field));
  const ids = formData.getAll("variantId");
  const names = formData.getAll("variantName");
  const prices = formData.getAll("variantPrice");
  const sent = Math.max(ids.length, names.length, prices.length);

  return {
    id: read("id"),
    updatedAt: read("updatedAt"),
    name: read("name"),
    description: read("description"),
    leadDays: read("leadDays"),
    allowsDelivery: formData.has("allowsDelivery"),
    agendaWeight: read("agendaWeight"),
    // One more than the limit is enough for the schema to refuse the list.
    variants: Array.from(
      { length: Math.min(sent, MAX_VARIANTS + 1) },
      (_, index) => ({
        id: asText(ids[index]),
        name: asText(names[index]),
        price: asText(prices[index]),
      }),
    ),
  };
}

// NaN is not valid in the schema, which has the message of the field.
const toInteger = (text: string) =>
  /^\d{1,4}$/.test(text.trim()) ? Number(text) : NaN;

/** Turns the text of the form into the input of the schemas in `product.ts`. */
export function toProductInput({ id, updatedAt, ...form }: ProductForm) {
  return {
    ...(id && { id, updatedAt }),
    name: form.name,
    description: form.description,
    leadDays: toInteger(form.leadDays),
    allowsDelivery: form.allowsDelivery,
    agendaWeight: toInteger(form.agendaWeight),
    variants: form.variants.map((variant) => ({
      ...(variant.id && { id: variant.id }),
      // The schema accepts null only when there is a single price.
      name: variant.name.trim() ? variant.name : null,
      // Zero is below the minimum. NaN would stop the schema before it compares
      // the names, and their errors would only show in a second try.
      priceCents: parseCents(variant.price) ?? 0,
    })),
  };
}

const FORM_FIELDS = ["name", "description", "leadDays", "agendaWeight"];

/** The first message of each field, under the name that the form uses. */
export function toProductFormErrors(
  issues: readonly { path: PropertyKey[]; message: string }[],
): ProductFormErrors {
  const errors: ProductFormErrors = {};
  for (const { path, message } of issues) {
    errors[toFormField(path.map(String))] ??= message;
  }
  return errors;
}

function toFormField([field = "", index, variantField]: string[]): string {
  if (FORM_FIELDS.includes(field)) return field;
  if (variantField === "name") return `variants.${index}.name`;
  if (variantField === "priceCents") return `variants.${index}.price`;
  return "form";
}
