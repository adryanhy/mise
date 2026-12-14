import { describe, expect, it } from "vitest";
import { createProductSchema, updateProductSchema } from "./product";
import {
  EMPTY_PRODUCT,
  readProductForm,
  toProductForm,
  toProductFormErrors,
  toProductInput,
  type ProductForm,
} from "./product-form";

const ID = "00000000-0000-4000-8000-00000000000a";
const VARIANT_ID = "00000000-0000-4000-8000-00000000000b";

const typed: ProductForm = {
  id: "",
  updatedAt: "",
  name: "Bolo de cenoura",
  description: "Com cobertura",
  leadDays: "2",
  allowsDelivery: true,
  agendaWeight: "3",
  variants: [
    { id: "", name: "P", price: "50" },
    { id: "", name: "G", price: "R$ 1.234,56" },
  ],
};

function toFormData({ variants, allowsDelivery, ...fields }: ProductForm) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  if (allowsDelivery) data.set("allowsDelivery", "on");
  for (const { id, name, price } of variants) {
    data.append("variantId", id);
    data.append("variantName", name);
    data.append("variantPrice", price);
  }
  return data;
}

const errorsOf = (change: Partial<ProductForm>) =>
  toProductFormErrors(
    createProductSchema.safeParse(toProductInput({ ...typed, ...change })).error
      ?.issues ?? [],
  );

describe("readProductForm", () => {
  it("reads what the user typed, without changing it", () => {
    expect(readProductForm(toFormData(typed))).toEqual(typed);
    expect(
      readProductForm(toFormData({ ...typed, allowsDelivery: false })),
    ).toMatchObject({ allowsDelivery: false });
  });

  it("reads missing fields and files as blank", () => {
    const data = new FormData();
    data.set("name", new File(["x"], "x.txt"));
    data.append("variantPrice", "10");

    expect(readProductForm(data)).toEqual({
      ...EMPTY_PRODUCT,
      agendaWeight: "",
      variants: [{ id: "", name: "", price: "10" }],
    });
  });

  it("ignores a store or a user in the form", () => {
    const data = toFormData(typed);
    data.set("storeId", "forged");
    data.set("userId", "forged");

    expect(readProductForm(data)).toEqual(typed);
  });

  it("does not hide that there are too many variations", () => {
    const variants = Array.from({ length: 5000 }, (_, index) => ({
      id: "",
      name: String(index),
      price: "1",
    }));
    const form = readProductForm(toFormData({ ...typed, variants }));

    expect(form.variants).toHaveLength(51);
    expect(errorsOf(form)).toEqual({
      form: "Use até 50 variações por produto.",
    });
  });
});

describe("toProductInput", () => {
  it("prepares a new product", () => {
    expect(createProductSchema.parse(toProductInput(typed))).toEqual({
      name: "Bolo de cenoura",
      description: "Com cobertura",
      leadDays: 2,
      allowsDelivery: true,
      agendaWeight: 3,
      variants: [
        { name: "P", priceCents: 5000 },
        { name: "G", priceCents: 123456 },
      ],
    });
  });

  it("returns to the same product when nothing changes", () => {
    const product = {
      id: ID,
      updatedAt: new Date("2026-01-02T03:04:05.678Z"),
      name: "Bolo",
      description: null,
      leadDays: 0,
      allowsDelivery: false,
      agendaWeight: 1000,
      variants: [{ id: VARIANT_ID, name: null, priceCents: 10_000_000 }],
    };

    expect(
      updateProductSchema.parse(toProductInput(toProductForm(product))),
    ).toEqual(product);
  });

  it("offers one blank price when the product has none", () => {
    const { variants } = toProductForm({
      id: ID,
      updatedAt: new Date(),
      name: "Bolo",
      description: null,
      leadDays: 0,
      allowsDelivery: false,
      agendaWeight: 1,
      variants: [],
    });

    expect(variants).toEqual([{ id: "", name: "", price: "" }]);
  });
});

describe("errors of the form", () => {
  it("accepts one price without a name", () => {
    expect(
      errorsOf({ variants: [{ id: "", name: " ", price: "10" }] }),
    ).toEqual({});
  });

  it("puts each problem under the field that has it", () => {
    expect(
      errorsOf({
        name: " ",
        description: "x".repeat(501),
        leadDays: "",
        agendaWeight: "",
        variants: [
          { id: "", name: "P", price: "0" },
          { id: "", name: "", price: "10" },
          { id: "", name: "p", price: "abc" },
        ],
      }),
    ).toEqual({
      name: "Informe o nome do produto.",
      description: "Use até 500 caracteres.",
      leadDays: "Informe de 0 a 365 dias.",
      agendaWeight: "Informe um peso inteiro de 1 a 1000.",
      "variants.0.price": "Informe um preço entre R$ 0,01 e R$ 100.000,00.",
      "variants.1.name": "Informe o nome da variação.",
      "variants.2.name": "Já existe uma variação com este nome.",
      "variants.2.price": "Informe um preço entre R$ 0,01 e R$ 100.000,00.",
    });
  });

  it.each(["1,5", "1.5", "-1", "1e2", "0x1", "366", "99999", "dois"])(
    "rejects %j as a number of days",
    (leadDays) => {
      expect(errorsOf({ leadDays })).toEqual({
        leadDays: "Informe de 0 a 365 dias.",
      });
    },
  );

  it.each([["id"], ["updatedAt"], ["variants"], ["variants", 0, "id"]])(
    "shows a problem in %j as one of the whole form",
    (...path) => {
      expect(toProductFormErrors([{ path, message: "Errado." }])).toEqual({
        form: "Errado.",
      });
    },
  );
});
