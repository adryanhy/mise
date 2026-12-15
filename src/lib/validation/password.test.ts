import { describe, expect, it } from "vitest";
import { newPasswordSchema } from "./password";

describe("newPasswordSchema", () => {
  it.each(["a".repeat(12), "a".repeat(72), "á".repeat(36), "  com espaços  "])(
    "accepts %s as it is",
    (password) => {
      expect(newPasswordSchema.parse(password)).toBe(password);
    },
  );

  it.each([
    ["a".repeat(11), "A senha precisa de pelo menos 12 caracteres"],
    ["a".repeat(73), "A senha é longa demais"],
    ["á".repeat(37), "A senha é longa demais"],
  ])("refuses %s", (password, message) => {
    const result = newPasswordSchema.safeParse(password);
    expect(result.error?.issues[0]?.message).toBe(message);
  });
});
