import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser } from "@/server/auth";
import {
  createProduct,
  setProductActive,
  updateProduct,
  type CatalogResult,
} from "@/server/catalog/products";
import { saveProduct, setActive } from "./actions";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("redirected");
  }),
}));
vi.mock("@/server/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/server/catalog/products", () => ({
  createProduct: vi.fn(),
  updateProduct: vi.fn(),
  setProductActive: vi.fn(),
}));

const ID = "00000000-0000-4000-8000-00000000000a";
const UPDATED_AT = "2026-01-02T03:04:05.678Z";
const saved = { ok: true, product: {} } as CatalogResult;

function form(fields: Record<string, string> = {}) {
  const data = new FormData();
  const values = {
    id: "",
    updatedAt: "",
    name: "Bolo",
    description: "",
    leadDays: "2",
    agendaWeight: "1",
    variantId: "",
    variantName: "",
    variantPrice: "50,00",
    userId: "forged",
    storeId: "forged",
    ...fields,
  };
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const input = {
  name: "Bolo",
  description: "",
  leadDays: 2,
  allowsDelivery: false,
  agendaWeight: 1,
  variants: [{ name: null, priceCents: 5000 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireUser).mockResolvedValue({ id: "session-user" });
});

it("does nothing when the login check refuses the request", async () => {
  vi.mocked(requireUser).mockRejectedValue(new Error("refused"));

  await expect(saveProduct(null, form())).rejects.toThrow("refused");
  await expect(saveProduct(null, form({ id: ID }))).rejects.toThrow("refused");
  await expect(setActive(null, form({ id: ID }))).rejects.toThrow("refused");
  expect(createProduct).not.toHaveBeenCalled();
  expect(updateProduct).not.toHaveBeenCalled();
  expect(setProductActive).not.toHaveBeenCalled();
});

describe("saveProduct", () => {
  it("creates a product with only the user of the session", async () => {
    vi.mocked(createProduct).mockResolvedValue(saved);

    await expect(saveProduct(null, form())).rejects.toThrow("redirected");
    expect(createProduct).toHaveBeenCalledExactlyOnceWith(
      "session-user",
      input,
    );
    expect(updateProduct).not.toHaveBeenCalled();
    expect(revalidatePath).toHaveBeenCalledWith("/catalogo");
    expect(redirect).toHaveBeenCalledWith("/catalogo?salvo=1");
  });

  it("changes a product with only the user of the session", async () => {
    vi.mocked(updateProduct).mockResolvedValue(saved);
    const data = form({ id: ID, updatedAt: UPDATED_AT, variantId: ID });

    await expect(saveProduct(null, data)).rejects.toThrow("redirected");
    expect(updateProduct).toHaveBeenCalledExactlyOnceWith("session-user", {
      ...input,
      id: ID,
      updatedAt: UPDATED_AT,
      variants: [{ id: ID, name: null, priceCents: 5000 }],
    });
    expect(createProduct).not.toHaveBeenCalled();
  });

  it.each([
    [
      { ok: false, reason: "DUPLICATE_NAME" },
      "invalid",
      {
        name: "Já existe um produto com este nome. Ele pode estar desativado.",
      },
    ],
    [
      { ok: false, reason: "DUPLICATE_VARIANT_NAME" },
      "invalid",
      { form: "Há duas variações com o mesmo nome." },
    ],
    [
      { ok: false, reason: "NOT_FOUND" },
      "invalid",
      { form: "Este produto não existe." },
    ],
    [
      {
        ok: false,
        reason: "INVALID",
        issues: [{ path: ["variants", 0, "priceCents"], message: "Errado." }],
      },
      "invalid",
      { "variants.0.price": "Errado." },
    ],
    [{ ok: false, reason: "CONFLICT" }, "conflict", undefined],
    [{ ok: false, reason: "UNKNOWN_VARIANT" }, "conflict", undefined],
  ] satisfies [CatalogResult, string, object | undefined][])(
    "gives back what the user typed after %j",
    async (result, status, errors) => {
      vi.mocked(createProduct).mockResolvedValue(result);

      expect(await saveProduct(null, form())).toEqual({
        status,
        values: {
          id: "",
          updatedAt: "",
          name: "Bolo",
          description: "",
          leadDays: "2",
          allowsDelivery: false,
          agendaWeight: "1",
          variants: [{ id: "", name: "", price: "50,00" }],
        },
        ...(errors && { errors }),
      });
      expect(redirect).not.toHaveBeenCalled();
    },
  );
});

describe("setActive", () => {
  it.each([true, false])("sends active = %j", async (active) => {
    vi.mocked(setProductActive).mockResolvedValue(saved);
    const data = form({
      id: ID,
      updatedAt: UPDATED_AT,
      active: String(active),
    });

    expect(await setActive(null, data)).toEqual({ status: "saved", active });
    expect(setProductActive).toHaveBeenCalledExactlyOnceWith("session-user", {
      id: ID,
      updatedAt: UPDATED_AT,
      active,
    });
  });

  it("shows the current list after a refusal", async () => {
    vi.mocked(setProductActive).mockResolvedValue({
      ok: false,
      reason: "CONFLICT",
    });

    expect(await setActive(null, form())).toEqual({ status: "refused" });
    expect(revalidatePath).toHaveBeenCalledWith("/catalogo");
  });
});
