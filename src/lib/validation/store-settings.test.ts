import { describe, expect, it } from "vitest";
import {
  readStoreSettingsForm,
  storeSettingsSchema,
  toStoreSettingsErrors,
  type StoreSettings,
} from "./store-settings";

const form: StoreSettings = {
  name: "  Clínica Exemplo ",
  updatedAt: "2026-01-02T03:04:05.678Z",
};

const parse = (changes: Partial<StoreSettings> = {}) =>
  storeSettingsSchema.safeParse({ ...form, ...changes });

function errorsOf(changes: Partial<StoreSettings>) {
  const result = parse(changes);
  return result.success ? {} : toStoreSettingsErrors(result.error.issues);
}

describe("store settings", () => {
  it("are normalized", () => {
    expect(parse().data).toEqual({
      name: "Clínica Exemplo",
      updatedAt: "2026-01-02T03:04:05.678Z",
    });
  });

  it.each<Partial<StoreSettings>>([
    { name: "x".repeat(80) },
    // PostgreSQL counts one character, and JavaScript counts two.
    { name: "🎂".repeat(80) },
    { name: "<b>não é HTML</b>" },
  ])("accept the limits (%#)", (changes) => {
    expect(errorsOf(changes)).toEqual({});
  });

  it.each<[keyof StoreSettings, string]>([
    ["name", "   "],
    ["name", "x".repeat(81)],
    ["name", "duas\nlinhas"],
    ["name", "nulo\0"],
    ["updatedAt", ""],
    ["updatedAt", "ontem"],
  ])("refuse %s %j with a message only there", (field, value) => {
    const errors = errorsOf({ [field]: value });
    expect(Object.keys(errors)).toEqual([field]);
    expect(errors[field]).toMatch(/^[A-Z].+\.$/);
  });

  it("report every wrong field at once", () => {
    const errors = errorsOf({ name: "", updatedAt: "" });
    expect(Object.keys(errors).sort()).toEqual(["name", "updatedAt"]);
  });

  it("ignore fields that the form does not have", () => {
    const data = new FormData();
    for (const [name, value] of Object.entries(form)) data.set(name, value);
    data.set("storeId", "other");
    data.set("userId", "other");
    expect(readStoreSettingsForm(data)).toEqual(form);

    const input = { ...form, id: "x", storeId: "x" };
    expect(storeSettingsSchema.parse(input)).toEqual(parse().data);
  });

  it("read a missing field or a file as empty text", () => {
    const data = new FormData();
    data.set("name", new File(["x"], "x.txt"));
    const values = readStoreSettingsForm(data);
    expect(new Set(Object.values(values))).toEqual(new Set([""]));
  });
});
