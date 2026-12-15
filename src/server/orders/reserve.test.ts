import { describe, expect, it } from "vitest";
import { depositCents, reserveInputSchema } from "./reserve";

describe("depositCents", () => {
  it.each([
    [10000, 5000, 5000],
    // Half a cent goes up.
    [999, 5000, 500],
    [1, 5000, 1],
    // Less than half a cent goes down.
    [1, 4999, 0],
    [3, 3333, 1],
    [0, 5000, 0],
    [12345, 0, 0],
    [12345, 10000, 12345],
    // The largest total, without losing precision.
    [2_147_483_647, 5000, 1_073_741_824],
    [2_147_483_647, 9999, 2_147_268_899],
  ])("takes %i cents × %i bps as %i cents", (total, bps, deposit) => {
    expect(depositCents(total, bps)).toBe(deposit);
  });
});

describe("reserveInputSchema", () => {
  const input = {
    acceptanceKey: "k",
    items: [{ variantId: "0b7ad6a4-0bd4-4d07-8e57-0a7f3b0a1c11", quantity: 1 }],
    date: "2028-02-29",
    time: "00:00",
    type: "pickup",
    expectedTotalCents: 0,
  };

  it("accepts the limits", () => {
    for (const change of [
      { acceptanceKey: "k".repeat(200) },
      { time: "23:59" },
      { type: "delivery" },
      { expectedTotalCents: 2_147_483_647 },
    ]) {
      expect(
        reserveInputSchema.safeParse({ ...input, ...change }).success,
      ).toBe(true);
    }
  });

  it.each([
    { acceptanceKey: "" },
    { acceptanceKey: "k".repeat(201) },
    { date: "2027-02-29" },
    { date: "10000-01-01" },
    { time: "24:00" },
    { time: "9:00" },
    { type: "shipping" },
    { expectedTotalCents: -1 },
    { expectedTotalCents: 1.5 },
    { expectedTotalCents: 2_147_483_648 },
    { items: [] },
    { items: [{ variantId: "x", quantity: 1 }] },
    { items: [{ ...input.items[0], quantity: 0 }] },
  ])("refuses %j", (change) => {
    expect(reserveInputSchema.safeParse({ ...input, ...change }).success).toBe(
      false,
    );
  });
});
