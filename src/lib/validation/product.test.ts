import { describe, expect, it } from "vitest";
import {
  createProductSchema,
  productActiveSchema,
  updateProductSchema,
} from "./product";

const ID = "00000000-0000-4000-8000-00000000000a";
const OTHER_ID = "00000000-0000-4000-8000-00000000000b";

const valid = {
  name: "Bolo de cenoura",
  leadDays: 2,
  allowsDelivery: true,
  variants: [{ name: null, priceCents: 5000 }],
};
const validUpdate = { ...valid, id: ID, updatedAt: new Date() };

const create = (change: object) =>
  createProductSchema.safeParse({ ...valid, ...change });
const update = (change: object) =>
  updateProductSchema.safeParse({ ...validUpdate, ...change });

const paths = (result: ReturnType<typeof create | typeof update>) =>
  result.error?.issues.map((issue) => issue.path.join("."));

describe("product fields", () => {
  it("accepts a product without variations and keeps omitted fields out", () => {
    expect(create({}).data).toEqual(valid);
  });

  it.each([
    { name: "x" },
    { name: "é".repeat(80) },
    { name: "🎂".repeat(80) },
    { description: "x".repeat(500) },
    { description: "Linha 1\n\nLinha 2\tfim" },
    { leadDays: 0 },
    { leadDays: 365 },
    { agendaWeight: 1 },
    { agendaWeight: 1000 },
    { allowsDelivery: false },
    { variants: [{ name: null, priceCents: 1 }] },
    { variants: [{ name: null, priceCents: 10_000_000 }] },
  ])("accepts the limits: %#", (change) => {
    expect(create(change).data).toMatchObject(change);
  });

  it.each([
    ["name", undefined],
    ["name", ""],
    ["name", "   "],
    ["name", "x".repeat(81)],
    ["name", "🎂".repeat(81)],
    ["name", "a\u0000b"],
    ["name", "a\nb"],
    ["name", "a\ud800b"],
    ["description", "x".repeat(501)],
    ["description", "a\u0000b"],
    ["description", 1],
    ["leadDays", undefined],
    ["leadDays", -1],
    ["leadDays", 366],
    ["leadDays", 1.5],
    ["leadDays", "2"],
    ["allowsDelivery", undefined],
    ["allowsDelivery", "true"],
    ["agendaWeight", 0],
    ["agendaWeight", -1],
    ["agendaWeight", 1.5],
    ["agendaWeight", 1001],
    ["agendaWeight", null],
    ["agendaWeight", NaN],
    ["agendaWeight", "2"],
    ["variants", undefined],
    ["variants", []],
  ])("rejects %s: %j", (field, value) => {
    for (const result of [
      create({ [field]: value }),
      update({ [field]: value }),
    ]) {
      expect(new Set(paths(result))).toEqual(new Set([field]));
    }
  });

  it.each([undefined, null, 0, -1, 1.5, 10_000_001, Infinity, "100"])(
    "rejects the price %j",
    (priceCents) => {
      const result = create({ variants: [{ name: null, priceCents }] });

      expect(new Set(paths(result))).toEqual(
        new Set(["variants.0.priceCents"]),
      );
    },
  );

  it("accepts 50 variations and rejects 51", () => {
    const variants = (length: number) =>
      Array.from({ length }, (_, index) => ({
        name: `Tamanho ${index}`,
        priceCents: 1,
      }));

    for (const parse of [create, update]) {
      expect(parse({ variants: variants(50) }).success).toBe(true);
      expect(parse({ variants: variants(51) }).error?.issues).toEqual([
        expect.objectContaining({
          path: ["variants"],
          message: "Use até 50 variações por produto.",
        }),
      ]);
    }
  });

  it("removes spaces at the ends and uses one Unicode form", () => {
    const { data } = create({
      name: "  Pão  ",
      description: " a\r\nb ",
      variants: [{ name: " P ", priceCents: 1 }],
    });

    expect(data).toMatchObject({
      name: "Pão",
      description: "a\nb",
      variants: [{ name: "P", priceCents: 1 }],
    });
  });

  it.each([null, "", "  "])("turns the description %j into null", (value) => {
    expect(create({ description: value }).data?.description).toBeNull();
  });

  it("does not let the input choose the store or the situation", () => {
    const { data } = create({ storeId: OTHER_ID, active: false });

    expect(data).toEqual(valid);
  });

  it("explains every problem in Portuguese", () => {
    const { error } = createProductSchema.safeParse({});

    expect(error?.issues.map((issue) => issue.message)).toEqual([
      "Informe o nome do produto.",
      "Informe de 0 a 365 dias.",
      "Informe se o produto aceita entrega.",
      "Mantenha ao menos um preço. Para parar de vender, desative o produto.",
    ]);
  });
});

describe("variations", () => {
  const named = (...names: (string | null)[]) =>
    names.map((name) => ({ name, priceCents: 100 }));

  it.each([[named("P", "M")], [named("P")]])("accepts %j", (variants) => {
    expect(create({ variants }).success).toBe(true);
  });

  it.each([
    [["P", "p"], "variants.1.name"],
    [["P", " P "], "variants.1.name"],
    [["Pão", "PÃO"], "variants.1.name"],
    [["P", null], "variants.1.name"],
    [[null, "P"], "variants.0.name"],
    [["P", ""], "variants.1.name"],
    [["P", "x".repeat(81)], "variants.1.name"],
  ])("rejects the names %j", (names, path) => {
    expect(paths(create({ variants: named(...names) }))).toEqual([path]);
  });

  it("ignores an id in a new product", () => {
    const variants = [{ id: ID, name: null, priceCents: 100 }];

    expect(create({ variants }).data?.variants).toEqual(named(null));
  });

  it("rejects the same id twice in an edit, even in another case", () => {
    const [first, second] = named("P", "M");
    const result = update({
      variants: [
        { ...first, id: ID },
        { ...second, id: ID.toUpperCase() },
      ],
    });

    expect(paths(result)).toEqual(["variants"]);
  });
});

describe("version", () => {
  const date = new Date("2026-12-14T12:00:00.123Z");

  it.each([date, date.toISOString()])("accepts %j", (updatedAt) => {
    expect(update({ updatedAt }).data?.updatedAt).toEqual(date);
    expect(
      productActiveSchema.parse({ id: ID, updatedAt, active: true }),
    ).toEqual({ id: ID, updatedAt: date, active: true });
  });

  it.each([undefined, null, "", "yesterday", 0, new Date(NaN)])(
    "rejects %j",
    (updatedAt) => {
      expect(paths(update({ updatedAt }))).toEqual(["updatedAt"]);
      expect(
        productActiveSchema.safeParse({ id: ID, updatedAt, active: true })
          .success,
      ).toBe(false);
    },
  );

  it.each([undefined, "1", "' OR 1=1"])("rejects the id %j", (id) => {
    expect(paths(update({ id }))).toEqual(["id"]);
  });
});
