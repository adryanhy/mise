import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import type {
  CreateProductInput,
  UpdateProductInput,
} from "@/lib/validation/product";
import {
  createProduct,
  listProducts,
  listSellable,
  setProductActive,
  updateProduct,
  type CatalogProduct,
  type CatalogResult,
} from "@/server/catalog/products";
// eslint-disable-next-line no-restricted-imports -- closes the pool that withUserStore leaves open
import { getDb } from "@/server/db";
import { StoreAccessError, withUserStore, type Tx } from "@/server/with-store";
import { createLocalAdminClient } from "../../prisma/local-admin";

const storeA = { id: randomUUID(), userId: randomUUID(), name: "Catalog A" };
const storeB = { id: randomUUID(), userId: randomUUID(), name: "Catalog B" };
const inStores = { storeId: { in: [storeA.id, storeB.id] } };

let admin: PrismaClient;

async function clearCatalog() {
  await admin.productVariant.deleteMany({ where: inStores });
  await admin.product.deleteMany({ where: inStores });
}

beforeAll(async () => {
  admin = createLocalAdminClient();
  for (const { id, userId, name } of [storeA, storeB]) {
    await admin.store.create({
      data: { id, name, members: { create: { userId } } },
    });
  }
});

beforeEach(async () => {
  await clearCatalog();
  await admin.store.updateMany({
    where: { id: { in: [storeA.id, storeB.id] } },
    data: { deliveryFeeCents: null },
  });
});

afterAll(async () => {
  await clearCatalog();
  await admin.storeMember.deleteMany({ where: inStores });
  await admin.store.deleteMany({ where: { id: inStores.storeId } });
  await Promise.all([admin.$disconnect(), getDb().$disconnect()]);
});

const cake: CreateProductInput = {
  name: "Bolo",
  leadDays: 2,
  allowsDelivery: true,
  variants: [{ name: null, priceCents: 5000 }],
};
const sizes = [
  { name: "P", priceCents: 3000 },
  { name: "M", priceCents: 5000 },
];

function unwrap(result: CatalogResult): CatalogProduct {
  if (!result.ok) throw new Error(`Refused: ${JSON.stringify(result)}`);
  return result.product;
}

const create = async (
  change: Partial<CreateProductInput> = {},
  store = storeA,
) => unwrap(await createProduct(store.userId, { ...cake, ...change }));

const edit = (
  product: CatalogProduct,
  change: Partial<UpdateProductInput> = {},
  store = storeA,
) =>
  updateProduct(store.userId, {
    id: product.id,
    updatedAt: product.updatedAt,
    name: product.name,
    leadDays: product.leadDays,
    allowsDelivery: product.allowsDelivery,
    variants: product.variants,
    ...change,
  });

const setActive = (product: CatalogProduct, active: boolean, store = storeA) =>
  setProductActive(store.userId, {
    id: product.id,
    updatedAt: product.updatedAt,
    active,
  });

/** Everything stored for the test stores, to prove that nothing changed. */
const snapshot = () =>
  admin.product.findMany({
    where: inStores,
    include: { variants: { orderBy: { id: "asc" } } },
    orderBy: { id: "asc" },
  });

async function expectRefused(
  run: () => Promise<CatalogResult>,
  reason: string,
) {
  const before = await snapshot();
  expect(await run()).toMatchObject({ ok: false, reason });
  expect(await snapshot()).toEqual(before);
}

const variantByName = (product: CatalogProduct, name: string | null) => {
  const found = product.variants.find((variant) => variant.name === name);
  if (!found) throw new Error(`No variant ${name}`);
  return found;
};

describe("createProduct", () => {
  it("creates a product without variations, with one price", async () => {
    const product = await create();

    expect(product).toEqual({
      id: expect.any(String),
      name: "Bolo",
      description: null,
      leadDays: 2,
      allowsDelivery: true,
      agendaWeight: 1,
      active: true,
      updatedAt: expect.any(Date),
      variants: [{ id: expect.any(String), name: null, priceCents: 5000 }],
    });
    expect(await listProducts(storeA.userId)).toEqual([product]);
  });

  it("creates a product with one price per variation", async () => {
    const { variants } = await create({ variants: sizes });

    expect(variants).toMatchObject(sizes);
  });

  it("keeps the weight that was sent", async () => {
    expect((await create({ agendaWeight: 3 })).agendaWeight).toBe(3);
  });

  it.each([0, -1, 1.5])("refuses the weight %j", async (agendaWeight) => {
    await expectRefused(
      () => createProduct(storeA.userId, { ...cake, agendaWeight }),
      "INVALID",
    );
  });

  it("says which fields are invalid", async () => {
    const variants = [...sizes, { name: "p", priceCents: 1 }];

    expect(await createProduct(storeA.userId, { ...cake, variants })).toEqual({
      ok: false,
      reason: "INVALID",
      issues: [
        {
          path: ["variants", 2, "name"],
          message: "Já existe uma variação com este nome.",
        },
      ],
    });
  });

  it.each(["Bolo", "BOLO", "  bolo  "])(
    "refuses the repeated name %j, also of an inactive product",
    async (name) => {
      const product = await create();
      const run = () => createProduct(storeA.userId, { ...cake, name });

      await expectRefused(run, "DUPLICATE_NAME");
      unwrap(await setActive(product, false));
      await expectRefused(run, "DUPLICATE_NAME");
    },
  );

  it("creates only one of two simultaneous products with the same name", async () => {
    const results = await Promise.all([
      createProduct(storeA.userId, cake),
      createProduct(storeA.userId, { ...cake, name: "bolo" }),
    ]);

    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results).toContainEqual({ ok: false, reason: "DUPLICATE_NAME" });
    expect(await snapshot()).toHaveLength(1);
  });

  // JavaScript and PostgreSQL disagree about the lower case of this letter, so
  // only the index finds the repetition.
  it("turns a repetition that only the index finds into a reason", async () => {
    const variants = [
      { name: "İ", priceCents: 1 },
      { name: "i", priceCents: 2 },
    ];

    await expectRefused(
      () => createProduct(storeA.userId, { ...cake, variants }),
      "DUPLICATE_VARIANT_NAME",
    );

    const product = await create();
    await expectRefused(
      () => edit(product, { variants }),
      "DUPLICATE_VARIANT_NAME",
    );
  });

  it("refuses a user without a store", async () => {
    await expect(createProduct(randomUUID(), cake)).rejects.toBeInstanceOf(
      StoreAccessError,
    );
  });
});

describe("updateProduct", () => {
  it("changes the fields and keeps the id of the variant", async () => {
    const product = await create({ description: "Antiga", agendaWeight: 3 });
    const [variant] = product.variants;
    const updated = unwrap(
      await edit(product, {
        name: "Torta",
        description: "Nova",
        leadDays: 0,
        allowsDelivery: false,
        agendaWeight: 7,
        variants: [{ id: variant?.id, name: null, priceCents: 1 }],
      }),
    );

    expect(updated).toEqual({
      id: product.id,
      name: "Torta",
      description: "Nova",
      leadDays: 0,
      allowsDelivery: false,
      agendaWeight: 7,
      active: true,
      updatedAt: expect.any(Date),
      variants: [{ id: variant?.id, name: null, priceCents: 1 }],
    });
  });

  it("keeps the weight and the description that were omitted", async () => {
    const product = await create({ description: "Texto", agendaWeight: 3 });

    expect(unwrap(await edit(product))).toMatchObject({
      description: "Texto",
      agendaWeight: 3,
    });
  });

  it.each([0, -1, 1.5])("refuses the weight %j", async (agendaWeight) => {
    const product = await create();

    await expectRefused(() => edit(product, { agendaWeight }), "INVALID");
  });

  it("changes the version when only a variant changed", async () => {
    const product = await create({ variants: sizes });
    const updated = unwrap(
      await edit(product, {
        variants: product.variants.map((v) => ({ ...v, priceCents: 1 })),
      }),
    );

    expect(updated.updatedAt.getTime()).toBeGreaterThan(
      product.updatedAt.getTime(),
    );
    await expectRefused(() => edit(product), "CONFLICT");
  });

  it("always creates a later version, even with the clock behind", async () => {
    let product = await create();
    vi.useFakeTimers({ now: product.updatedAt, toFake: ["Date"] });
    try {
      for (const run of [
        () => edit(product),
        () => setActive(product, false),
        () => edit(product),
      ]) {
        const before = product.updatedAt.getTime();
        product = unwrap(await run());
        expect(product.updatedAt.getTime()).toBe(before + 1);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps, creates and deactivates variants", async () => {
    const product = await create({ variants: sizes });
    const small = variantByName(product, "P");
    const medium = variantByName(product, "M");
    const updated = unwrap(
      await edit(product, {
        variants: [
          { id: small.id, name: "Pequeno", priceCents: 3500 },
          { name: "G", priceCents: 9000 },
        ],
      }),
    );

    expect(updated.variants).toEqual([
      { id: small.id, name: "Pequeno", priceCents: 3500 },
      { id: expect.any(String), name: "G", priceCents: 9000 },
    ]);
    // The removed variant stays in the database, as it was.
    expect(
      await admin.productVariant.findUnique({ where: { id: medium.id } }),
    ).toMatchObject({ name: "M", priceCents: 5000, active: false });
  });

  it("changes to variations and back", async () => {
    const simple = await create();
    const varied = unwrap(await edit(simple, { variants: sizes }));
    expect(varied.variants).toMatchObject(sizes);

    const back = unwrap(
      await edit(varied, { variants: [{ name: null, priceCents: 4000 }] }),
    );
    expect(back.variants).toEqual([
      { id: expect.any(String), name: null, priceCents: 4000 },
    ]);

    // Also with the same row, which gains and loses the name.
    const [variant] = back.variants;
    for (const name of ["Único", null]) {
      const product = unwrap(
        await edit((await listProducts(storeA.userId))[0]!, {
          variants: [{ id: variant?.id, name, priceCents: 4000 }],
        }),
      );
      expect(product.variants).toEqual([{ ...variant, name }]);
    }
  });

  it("exchanges the names of two variants", async () => {
    const product = await create({ variants: sizes });
    const small = variantByName(product, "P");
    const medium = variantByName(product, "M");
    const { variants } = unwrap(
      await edit(product, {
        variants: [
          { ...small, name: "M" },
          { ...medium, name: "P" },
        ],
      }),
    );

    expect(variants).toEqual([
      { ...small, name: "M" },
      { ...medium, name: "P" },
    ]);
  });

  it("uses the name of a removed variant again, in a new row", async () => {
    const product = await create({ variants: sizes });
    const small = variantByName(product, "P");
    const without = unwrap(
      await edit(product, { variants: [variantByName(product, "M")] }),
    );
    const again = unwrap(
      await edit(without, {
        variants: [...without.variants, { name: "P", priceCents: 1 }],
      }),
    );

    expect(variantByName(again, "P").id).not.toBe(small.id);
    expect(
      await admin.productVariant.count({ where: { productId: product.id } }),
    ).toBe(3);
  });

  it("refuses repeated variant names", async () => {
    const product = await create({ variants: sizes });
    const variants = product.variants.map((v) => ({ ...v, name: "P" }));

    await expectRefused(() => edit(product, { variants }), "INVALID");
  });

  it("refuses to remove the last variant and suggests to deactivate", async () => {
    const product = await create();
    const before = await snapshot();

    expect(await edit(product, { variants: [] })).toEqual({
      ok: false,
      reason: "INVALID",
      issues: [
        {
          path: ["variants"],
          message: expect.stringContaining("desative o produto"),
        },
      ],
    });
    expect(await snapshot()).toEqual(before);
  });

  it("refuses the name of another product, even inactive", async () => {
    const product = await create();
    const other = await create({ name: "Torta" });

    await expectRefused(
      () => edit(product, { name: "TORTA" }),
      "DUPLICATE_NAME",
    );
    unwrap(await setActive(other, false));
    await expectRefused(
      () => edit(product, { name: "TORTA" }),
      "DUPLICATE_NAME",
    );
  });

  it("refuses an inactive, unknown or foreign variant id", async () => {
    const product = await create({ variants: sizes });
    const removed = variantByName(product, "P");
    const kept = variantByName(product, "M");
    const current = unwrap(await edit(product, { variants: [kept] }));
    const other = await create({ name: "Torta" });
    const foreign = await create({}, storeB);

    for (const id of [
      removed.id,
      randomUUID(),
      other.variants[0]?.id,
      foreign.variants[0]?.id,
    ]) {
      await expectRefused(
        () =>
          edit(current, {
            name: "Outro",
            variants: [kept, { id, name: "X", priceCents: 1 }],
          }),
        "UNKNOWN_VARIANT",
      );
    }
  });

  it("refuses a product that does not exist", async () => {
    const product = await create();

    await expectRefused(() => edit(product, { id: randomUUID() }), "NOT_FOUND");
  });

  it("writes only one of several simultaneous edits", async () => {
    let product = await create({ variants: sizes });

    for (let round = 0; round < 5; round += 1) {
      const current = product;
      const results = await Promise.all(
        [1, 2, 3, 4].map((priceCents) =>
          edit(current, {
            variants: current.variants.map((v) => ({ ...v, priceCents })),
          }),
        ),
      );

      const written = results.filter((result) => result.ok);
      expect(written).toHaveLength(1);
      expect(
        results.filter((r) => !r.ok && r.reason === "CONFLICT"),
      ).toHaveLength(3);
      [product] = (await listProducts(storeA.userId)) as [CatalogProduct];
      expect(product).toEqual(written[0]?.product);
    }
  });
});

describe("setProductActive", () => {
  it("hides the product from the sale, keeps it in the panel and brings it back", async () => {
    const product = await create({ variants: sizes });
    const before = await admin.productVariant.findMany({ where: inStores });

    const inactive = unwrap(await setActive(product, false));
    expect(inactive).toEqual({
      ...product,
      active: false,
      updatedAt: inactive.updatedAt,
    });
    expect(await listSellable(storeA.userId)).toEqual([]);
    expect(await listProducts(storeA.userId)).toEqual([inactive]);
    expect(await admin.productVariant.findMany({ where: inStores })).toEqual(
      before,
    );

    const active = unwrap(await setActive(inactive, true));
    expect(active).toEqual({ ...product, updatedAt: active.updatedAt });
    expect(await listSellable(storeA.userId)).toHaveLength(1);
  });

  it("refuses an old version", async () => {
    const product = await create();
    unwrap(await edit(product));

    await expectRefused(() => setActive(product, false), "CONFLICT");
  });

  it("refuses a product that does not exist", async () => {
    const product = await create();

    await expectRefused(
      () => setActive({ ...product, id: randomUUID() }, false),
      "NOT_FOUND",
    );
  });
});

describe("listSellable", () => {
  const setFee = (deliveryFeeCents: number | null) =>
    withUserStore(storeA.userId, (tx) =>
      tx.store.updateMany({ data: { deliveryFeeCents } }),
    );

  it.each([
    { fee: null, allowsDelivery: true, canDeliver: false },
    { fee: null, allowsDelivery: false, canDeliver: false },
    { fee: 0, allowsDelivery: true, canDeliver: true },
    { fee: 0, allowsDelivery: false, canDeliver: false },
    { fee: 1000, allowsDelivery: true, canDeliver: true },
    { fee: 1000, allowsDelivery: false, canDeliver: false },
  ])("%j", async ({ fee, allowsDelivery, canDeliver }) => {
    await create({ allowsDelivery });
    await setFee(fee);

    expect(await listSellable(storeA.userId)).toMatchObject([{ canDeliver }]);
  });

  it("returns only what the bot needs, without removed variants", async () => {
    const product = await create({ variants: sizes });
    const kept = variantByName(product, "M");
    unwrap(await edit(product, { variants: [kept] }));

    expect(await listSellable(storeA.userId)).toEqual([
      {
        id: product.id,
        name: "Bolo",
        description: null,
        leadDays: 2,
        agendaWeight: 1,
        canDeliver: false,
        variants: [kept],
      },
    ]);
  });

  it("ignores a product without an active variant", async () => {
    await create();
    await admin.productVariant.updateMany({
      where: inStores,
      data: { active: false },
    });

    expect(await listSellable(storeA.userId)).toEqual([]);
  });
});

describe("store isolation", () => {
  it("lists only the products of the own store", async () => {
    const own = await create();
    const foreign = await create({ name: "Torta" }, storeB);

    expect(await listProducts(storeA.userId)).toEqual([own]);
    expect(await listProducts(storeB.userId)).toEqual([foreign]);
    expect(await listSellable(storeA.userId)).toMatchObject([{ id: own.id }]);
  });

  it("allows the same name in another store", async () => {
    await create();

    expect((await create({}, storeB)).name).toBe("Bolo");
  });

  it("refuses to change a product of the other store", async () => {
    const foreign = await create({}, storeB);

    await expectRefused(
      () => edit(foreign, { variants: [{ name: null, priceCents: 1 }] }),
      "NOT_FOUND",
    );
    await expectRefused(() => setActive(foreign, false), "NOT_FOUND");
  });

  it("sees and changes nothing of the other store without any filter", async () => {
    await create({}, storeB);
    const before = await snapshot();

    const result = await withUserStore(storeA.userId, async (tx) => [
      await tx.product.findMany(),
      await tx.productVariant.findMany(),
      await tx.product.updateMany({ data: { name: "x" } }),
      await tx.productVariant.updateMany({ data: { priceCents: 1 } }),
    ]);

    expect(result).toEqual([[], [], { count: 0 }, { count: 0 }]);
    expect(await snapshot()).toEqual(before);
  });

  it("sees nothing without a context", async () => {
    await create();

    expect(await getDb().product.findMany()).toEqual([]);
    expect(await getDb().productVariant.findMany()).toEqual([]);
  });

  const fields = { name: "x", leadDays: 0, allowsDelivery: false };
  it.each<[string, RegExp, (tx: Tx, foreignId: string) => Promise<unknown>]>([
    [
      "a product in the other store",
      /row-level security/,
      (tx) => tx.product.create({ data: { ...fields, storeId: storeB.id } }),
    ],
    [
      "a variant in the other store",
      /row-level security/,
      (tx, productId) =>
        tx.productVariant.create({
          data: { storeId: storeB.id, productId, name: "x", priceCents: 1 },
        }),
    ],
    [
      "an own variant in a product of the other store",
      /product_variant_store_id_product_id_fkey/,
      (tx, productId) =>
        tx.productVariant.create({
          data: { storeId: storeA.id, productId, name: "x", priceCents: 1 },
        }),
    ],
  ])("cannot create %s", async (_what, message, run) => {
    const { id } = await create({}, storeB);
    const before = await snapshot();

    await expect(
      withUserStore(storeA.userId, (tx) => run(tx, id)),
    ).rejects.toThrow(message);
    expect(await snapshot()).toEqual(before);
  });

  it.each<[string, (tx: Tx) => Promise<unknown>]>([
    ["delete products", (tx) => tx.product.deleteMany()],
    ["delete variants", (tx) => tx.productVariant.deleteMany()],
    [
      "move a product to another store",
      (tx) => tx.product.updateMany({ data: { storeId: storeB.id } }),
    ],
    [
      "move a variant to another product",
      (tx) => tx.productVariant.updateMany({ data: { productId: storeB.id } }),
    ],
  ])("cannot %s", async (_what, run) => {
    await create();
    const before = await snapshot();

    await expect(withUserStore(storeA.userId, run)).rejects.toThrow(
      /denied|negada/,
    );
    expect(await snapshot()).toEqual(before);
  });
});

describe("constraints", () => {
  it.each([
    ["product_name_length", { name: "" }],
    ["product_name_length", { name: "x".repeat(81) }],
    ["product_description_length", { description: "x".repeat(501) }],
    ["product_lead_days_range", { leadDays: -1 }],
    ["product_lead_days_range", { leadDays: 366 }],
    ["product_agenda_weight_range", { agendaWeight: 0 }],
    ["product_agenda_weight_range", { agendaWeight: 1001 }],
  ])("%s rejects %j", async (constraint, data) => {
    await create();

    await expect(
      withUserStore(storeA.userId, (tx) => tx.product.updateMany({ data })),
    ).rejects.toThrow(constraint);
  });

  it.each([
    ["product_variant_name_length", { name: "" }],
    ["product_variant_name_length", { name: "x".repeat(81) }],
    ["product_variant_price_cents_range", { priceCents: 0 }],
    ["product_variant_price_cents_range", { priceCents: 10_000_001 }],
  ])("%s rejects %j", async (constraint, data) => {
    await create();

    await expect(
      withUserStore(storeA.userId, (tx) =>
        tx.productVariant.updateMany({ data }),
      ),
    ).rejects.toThrow(constraint);
  });

  it.each(["P", "p", null])(
    "has one active variant named %j per product",
    async (name) => {
      const { id: productId } = await create({
        variants: [{ name: name && "P", priceCents: 1 }],
      });
      const data = { storeId: storeA.id, productId, name, priceCents: 1 };

      await admin.productVariant.create({ data: { ...data, active: false } });
      await expect(admin.productVariant.create({ data })).rejects.toMatchObject(
        { code: "P2002" },
      );
    },
  );
});
