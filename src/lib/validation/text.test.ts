import { describe, expect, it } from "vitest";
import { storeUserSchema } from "../../../scripts/store-user";
import { storeSettingsSchema } from "./store-settings";
import { hasInvalidCharacters } from "./text";

const range = (first: number, last: number) =>
  Array.from({ length: last - first + 1 }, (_, index) => first + index);

// The list of the contract, and not the one of the code.
const HIDDEN = [
  0x061c,
  0x200b,
  0x200e,
  0x200f,
  ...range(0x202a, 0x202e),
  ...range(0x2066, 0x2069),
  0xfeff,
].map((code) => [`U+${code.toString(16).toUpperCase()}`, code] as const);

const MESSAGE = "Remova os caracteres inválidos.";

/** Every text of the contract, as [field, what the schema answers]. */
const fields: [string, (text: string) => { error?: { issues: object[] } }][] = [
  [
    "name",
    (name) =>
      storeSettingsSchema.safeParse({
        name,
        updatedAt: "2026-01-02T03:04:05.678Z",
      }),
  ],
  [
    "storeName",
    (storeName) =>
      storeUserSchema.safeParse({
        email: "loja@example.com",
        password: "x".repeat(12),
        storeName,
      }),
  ],
];

describe("characters that hide or invert text", () => {
  it.each(HIDDEN)("refuses %s in every text of the store", (_name, code) => {
    for (const [field, parse] of fields) {
      const issues = parse(`a${String.fromCodePoint(code)}b`).error?.issues;

      expect(issues).toEqual([
        expect.objectContaining({ path: [field], message: MESSAGE }),
      ]);
    }
  });

  it.each([
    "Pão de açúcar",
    "Família 👨‍👩‍👧",
    "Bandeira 🏳️‍🌈",
    "Café",
    "中文 العربية עברית",
    "A & B <b>\"c\"</b> 'd'",
  ])("accepts %j in every text of the store", (text) => {
    for (const [, parse] of fields) {
      expect(parse(text).error).toBeUndefined();
    }
  });

  it("accepts a line break and a tab only in a text with lines", () => {
    for (const text of ["a\nb", "a\tb"]) {
      expect(hasInvalidCharacters(text)).toBe(true);
      expect(hasInvalidCharacters(text, { multiline: true })).toBe(false);
    }
  });

  it.each(["a\u0000b", "a\u0085b", "a\u007fb", "a\ud800b"])(
    "refuses %j with or without lines",
    (text) => {
      expect(hasInvalidCharacters(text)).toBe(true);
      expect(hasInvalidCharacters(text, { multiline: true })).toBe(true);
    },
  );
});
