import "server-only";
import type { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import {
  createProductSchema,
  productActiveSchema,
  updateProductSchema,
  type CreateProductInput,
  type ProductActiveInput,
  type UpdateProductInput,
} from "@/lib/validation/product";
import { lockStore } from "@/server/store/lock";
import { withUserStore, type Tx } from "@/server/with-store";

type Refusal =
  /** Another product of the store has this name, even if inactive. */
  | "DUPLICATE_NAME"
  /** Another active variant of the product has this name. */
  | "DUPLICATE_VARIANT_NAME"
  /** The product changed after the user read it. */
  | "CONFLICT"
  /** The store has no product with this id. */
  | "NOT_FOUND"
  /** A variant id is not an active variant of this product. */
  | "UNKNOWN_VARIANT";

export type CatalogResult =
  | { ok: true; product: CatalogProduct }
  | { ok: false; reason: Refusal }
  | {
      ok: false;
      reason: "INVALID";
      issues: { path: PropertyKey[]; message: string }[];
    };

export type CatalogProduct = Prisma.ProductGetPayload<{
  select: typeof productFields;
}>;

export type SellableProduct = Omit<
  CatalogProduct,
  "active" | "allowsDelivery" | "updatedAt"
> & { canDeliver: boolean };

const productFields = {
  id: true,
  name: true,
  description: true,
  leadDays: true,
  allowsDelivery: true,
  agendaWeight: true,
  active: true,
  updatedAt: true,
  variants: {
    where: { active: true },
    select: { id: true, name: true, priceCents: true },
    orderBy: [{ priceCents: "asc" }, { name: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.ProductSelect;

/** Every product of the store, also the inactive ones, with the active variants. */
export async function listProducts(userId: string): Promise<CatalogProduct[]> {
  return withUserStore(userId, (tx) =>
    tx.product.findMany({
      select: productFields,
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
  );
}

/** What the store sells now. `canDeliver` also depends on the fee of the store. */
export async function listSellable(userId: string): Promise<SellableProduct[]> {
  return withUserStore(userId, async (tx, storeId) => {
    const { deliveryFeeCents } = await tx.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { deliveryFeeCents: true },
    });
    const products = await tx.product.findMany({
      where: { active: true, variants: { some: { active: true } } },
      select: {
        id: true,
        name: true,
        description: true,
        leadDays: true,
        allowsDelivery: true,
        agendaWeight: true,
        variants: productFields.variants,
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });

    return products.map(({ allowsDelivery, ...product }) => ({
      ...product,
      canDeliver: allowsDelivery && deliveryFeeCents !== null,
    }));
  });
}

export async function createProduct(
  userId: string,
  input: CreateProductInput,
): Promise<CatalogResult> {
  return write(
    createProductSchema,
    input,
    userId,
    async (tx, storeId, data) => {
      const { variants, ...fields } = data;
      const { id } = await refuseDuplicate(
        "DUPLICATE_NAME",
        tx.product.create({
          data: { ...fields, storeId },
          select: { id: true },
        }),
      );
      for (const variant of variants) {
        await createVariant(tx, { ...variant, storeId, productId: id });
      }
      return id;
    },
  );
}

export async function updateProduct(
  userId: string,
  input: UpdateProductInput,
): Promise<CatalogResult> {
  return write(
    updateProductSchema,
    input,
    userId,
    async (tx, storeId, data) => {
      const { id: productId, updatedAt, variants, ...fields } = data;
      // First, because it also locks the product until the end of the transaction.
      await updateVersion(tx, { id: productId, updatedAt }, fields);

      const active = { productId, active: true };
      const current = await tx.productVariant.findMany({
        where: active,
        select: { id: true },
      });
      const currentIds = new Set(current.map(({ id }) => id));
      if (variants.some(({ id }) => id && !currentIds.has(id))) {
        throw new CatalogRefusal("UNKNOWN_VARIANT");
      }

      // The unique index covers only active variants. With all of them inactive,
      // two variants can exchange names.
      await tx.productVariant.updateMany({
        where: active,
        data: { active: false },
      });
      for (const { id, ...variant } of variants) {
        if (id) {
          await refuseDuplicate(
            "DUPLICATE_VARIANT_NAME",
            tx.productVariant.update({
              where: { id, productId },
              data: { ...variant, active: true },
            }),
          );
        } else {
          await createVariant(tx, { ...variant, storeId, productId });
        }
      }
      return productId;
    },
  );
}

/** Does not change the variants, so an active product returns as it was. */
export async function setProductActive(
  userId: string,
  input: ProductActiveInput,
): Promise<CatalogResult> {
  return write(
    productActiveSchema,
    input,
    userId,
    async (tx, _storeId, data) => {
      const { active, ...version } = data;
      await updateVersion(tx, version, { active });
      return version.id;
    },
  );
}

/** Carries a refusal out of the transaction, so that nothing is written. */
class CatalogRefusal extends Error {
  constructor(readonly reason: Refusal) {
    super(reason);
    this.name = "CatalogRefusal";
  }
}

/** Validates, runs `fn` in one transaction and returns the product that it wrote. */
async function write<S extends z.ZodType>(
  schema: S,
  input: z.input<S>,
  userId: string,
  fn: (tx: Tx, storeId: string, data: z.output<S>) => Promise<string>,
): Promise<CatalogResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(({ path, message }) => ({
      path,
      message,
    }));
    return { ok: false, reason: "INVALID", issues };
  }

  try {
    const product = await withUserStore(userId, async (tx, storeId) => {
      // The reservation reads prices under the same lock, so it never sees half
      // of an edit.
      await lockStore(tx, storeId);
      return tx.product.findUniqueOrThrow({
        where: { id: await fn(tx, storeId, parsed.data) },
        select: productFields,
      });
    });
    return { ok: true, product };
  } catch (error) {
    if (error instanceof CatalogRefusal) {
      return { ok: false, reason: error.reason };
    }
    throw error;
  }
}

/** Writes only over the version that the user saw, and always creates a later one. */
async function updateVersion(
  tx: Tx,
  { id, updatedAt }: { id: string; updatedAt: Date },
  data: Prisma.ProductUpdateManyMutationInput,
) {
  const next = new Date(Math.max(Date.now(), updatedAt.getTime() + 1));
  const { count } = await refuseDuplicate(
    "DUPLICATE_NAME",
    tx.product.updateMany({
      where: { id, updatedAt },
      data: { ...data, updatedAt: next },
    }),
  );
  if (count > 0) return;

  const exists = await tx.product.findUnique({
    where: { id },
    select: { id: true },
  });
  throw new CatalogRefusal(exists ? "CONFLICT" : "NOT_FOUND");
}

function createVariant(
  tx: Tx,
  data: Prisma.ProductVariantUncheckedCreateInput,
) {
  return refuseDuplicate(
    "DUPLICATE_VARIANT_NAME",
    tx.productVariant.create({ data }),
  );
}

async function refuseDuplicate<T>(reason: Refusal, query: Promise<T>) {
  try {
    return await query;
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new CatalogRefusal(reason);
    }
    throw error;
  }
}
