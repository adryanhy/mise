import { describe, expect, it } from "vitest";
import {
  readStoreSettingsForm,
  storeSettingsSchema,
  toStoreSettingsErrors,
  toStoreSettingsInput,
  type StoreSettingsForm,
} from "./store-settings";

const form: StoreSettingsForm = {
  name: "  Confeitaria Exemplo ",
  pixKeyType: "cpf",
  pixKey: "529.982.247-25",
  deposit: "33,5%",
  deliveryFee: "12,50",
  cancellationPolicy: " Sem devolução.\r\nCombine antes. ",
  updatedAt: "2026-01-02T03:04:05.678Z",
};

const parse = (changes: Partial<StoreSettingsForm> = {}) =>
  storeSettingsSchema.safeParse(toStoreSettingsInput({ ...form, ...changes }));

function errorsOf(changes: Partial<StoreSettingsForm>) {
  const result = parse(changes);
  return result.success ? {} : toStoreSettingsErrors(result.error.issues);
}

describe("store settings", () => {
  it("are normalized", () => {
    expect(parse().data).toEqual({
      name: "Confeitaria Exemplo",
      pixKeyType: "cpf",
      pixKey: "52998224725",
      depositBps: 3350,
      deliveryFeeCents: 1250,
      cancellationPolicy: "Sem devolução.\nCombine antes.",
      updatedAt: "2026-01-02T03:04:05.678Z",
    });
  });

  it("keep a free delivery apart from a fee that is not set", () => {
    expect(parse({ deliveryFee: "0" }).data?.deliveryFeeCents).toBe(0);
    expect(parse({ deliveryFee: " " }).data?.deliveryFeeCents).toBeNull();
  });

  it.each<Partial<StoreSettingsForm>>([
    { name: "x".repeat(80) },
    // PostgreSQL counts one character, and JavaScript counts two.
    { name: "🎂".repeat(80) },
    { deposit: "0" },
    { deposit: "100" },
    { deliveryFee: "1.000,00" },
    { cancellationPolicy: "🎂".repeat(1000) },
    { cancellationPolicy: "<b>não é HTML</b>" },
  ])("accept the limits (%#)", (changes) => {
    expect(errorsOf(changes)).toEqual({});
  });

  it.each<[keyof StoreSettingsForm, string]>([
    ["name", "   "],
    ["name", "x".repeat(81)],
    ["name", "duas\nlinhas"],
    ["name", "nulo\0"],
    ["pixKeyType", ""],
    ["pixKeyType", "outro"],
    ["pixKey", ""],
    ["pixKey", "529.982.247-24"],
    ["deposit", ""],
    ["deposit", "-1"],
    ["deposit", "100,01"],
    ["deposit", "33,333"],
    ["deliveryFee", "-1"],
    ["deliveryFee", "1.000,01"],
    ["deliveryFee", "12.50"],
    ["cancellationPolicy", " \n "],
    ["cancellationPolicy", "x".repeat(1001)],
    ["cancellationPolicy", "nulo\0"],
    ["updatedAt", ""],
    ["updatedAt", "ontem"],
  ])("refuse %s %j with a message only there", (field, value) => {
    const errors = errorsOf({ [field]: value });
    expect(Object.keys(errors)).toEqual([field]);
    expect(errors[field]).toMatch(/^[A-Z].+\.$/);
  });

  it("report every wrong field at once, without repeating the key", () => {
    const errors = errorsOf({
      name: "",
      pixKey: "529.982.247-24",
      deposit: "x",
      deliveryFee: "x",
      cancellationPolicy: "",
    });
    expect(Object.keys(errors).sort()).toEqual([
      "cancellationPolicy",
      "deliveryFee",
      "deposit",
      "name",
      "pixKey",
    ]);
    expect(JSON.stringify(errors)).not.toContain("529");
  });

  it("check the key against the chosen type", () => {
    expect(errorsOf({ pixKeyType: "phone" }).pixKey).toContain("celular");
  });

  it("ignore fields that the form does not have", () => {
    const data = new FormData();
    for (const [name, value] of Object.entries(form)) data.set(name, value);
    data.set("storeId", "other");
    data.set("userId", "other");
    expect(readStoreSettingsForm(data)).toEqual(form);

    const input = { ...toStoreSettingsInput(form), id: "x", storeId: "x" };
    expect(storeSettingsSchema.parse(input)).toEqual(parse().data);
  });

  it("read a missing field or a file as empty text", () => {
    const data = new FormData();
    data.set("name", new File(["x"], "x.txt"));
    const values = readStoreSettingsForm(data);
    expect(new Set(Object.values(values))).toEqual(new Set([""]));
  });
});
