import { describe, expect, it } from "vitest";
import { clientMessageSchema } from "./client-message";

describe("clientMessageSchema", () => {
  it.each([
    ["  oi  ", "oi"],
    ["👍🏽", "👍🏽"],
    ["linha 1\nlinha 2", "linha 1\nlinha 2"],
    ["😀".repeat(500), "😀".repeat(500)],
  ])("accepts %j", (value, expected) => {
    expect(clientMessageSchema.parse(value)).toBe(expected);
  });

  it.each([["" as unknown], [" \n "], ["a".repeat(501)], ["a\u202Eb"], [null]])(
    "refuses %j",
    (value) => {
      expect(clientMessageSchema.safeParse(value).success).toBe(false);
    },
  );
});
