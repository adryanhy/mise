import { z } from "zod";

// Counts characters as PostgreSQL does, and not UTF-16 units.
const maxLength = (max: number) =>
  [
    (value: string) => [...value].length <= max,
    `Use até ${max} caracteres.`,
  ] as const;

const INVALID_CHARACTERS = "Remova os caracteres inválidos.";

const name = (message: string) =>
  z
    .string(message)
    .trim()
    .normalize("NFC")
    .min(1, message)
    .refine(...maxLength(80))
    .regex(/^[^\p{Cc}\p{Cs}]*$/u, INVALID_CHARACTERS);

const integer = (min: number, max: number, message: string) =>
  z.int(message).min(min, message).max(max, message);

const id = z.uuid("Registro inválido.").toLowerCase();

const newVariant = z.object({
  /** Null only in a product without variations. */
  name: name("Informe o nome da variação.").nullable(),
  priceCents: integer(
    1,
    10_000_000,
    "Informe um preço entre R$ 0,01 e R$ 100.000,00.",
  ),
});

function checkVariantNames(
  variants: { name: string | null }[],
  context: z.RefinementCtx,
) {
  if (variants.length === 1) return;

  const seen = new Set<string>();
  variants.forEach((variant, index) => {
    const key = variant.name?.toLowerCase();
    if (key === undefined || seen.has(key)) {
      context.addIssue({
        code: "custom",
        path: [index, "name"],
        message:
          key === undefined
            ? "Informe o nome da variação."
            : "Já existe uma variação com este nome.",
      });
    } else {
      seen.add(key);
    }
  });
}

const NO_VARIANT =
  "Mantenha ao menos um preço. Para parar de vender, desative o produto.";

const product = z.object({
  name: name("Informe o nome do produto."),
  /** Omitted in an edit, it does not change. Null or blank clears it. */
  description: z
    .string("Descrição inválida.")
    .trim()
    .normalize("NFC")
    .overwrite((value) => value.replace(/\r\n?/g, "\n"))
    .refine(...maxLength(500))
    .regex(/^[^\p{Cc}\p{Cs}]*(?:[\n\t][^\p{Cc}\p{Cs}]*)*$/u, INVALID_CHARACTERS)
    .transform((value) => value || null)
    .nullish(),
  leadDays: integer(0, 365, "Informe de 0 a 365 dias."),
  allowsDelivery: z.boolean("Informe se o produto aceita entrega."),
  /** Omitted, it becomes 1 in a new product and does not change in an edit. */
  agendaWeight: integer(
    1,
    1000,
    "Informe um peso inteiro de 1 a 1000.",
  ).optional(),
});

/** Version that the user saw: the `updatedAt` of the product, as date or ISO text. */
const versioned = {
  id,
  updatedAt: z.union(
    [z.date(), z.iso.datetime().transform((value) => new Date(value))],
    "Versão inválida.",
  ),
};

export const createProductSchema = product.extend({
  variants: z
    .array(newVariant, NO_VARIANT)
    .min(1, NO_VARIANT)
    .superRefine(checkVariantNames),
});

export const updateProductSchema = product.extend({
  ...versioned,
  /** The full list: an active variant that is not here is deactivated. */
  variants: z
    .array(newVariant.extend({ id: id.optional() }), NO_VARIANT)
    .min(1, NO_VARIANT)
    .superRefine(checkVariantNames)
    .refine(
      (variants) => {
        const ids = variants.flatMap((variant) => variant.id ?? []);
        return new Set(ids).size === ids.length;
      },
      { error: "A mesma variação foi enviada mais de uma vez." },
    ),
});

export const productActiveSchema = z.object({
  ...versioned,
  active: z.boolean("Situação inválida."),
});

export type CreateProductInput = z.input<typeof createProductSchema>;
export type UpdateProductInput = z.input<typeof updateProductSchema>;
export type ProductActiveInput = z.input<typeof productActiveSchema>;
