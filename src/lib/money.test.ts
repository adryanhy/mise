import { describe, expect, it } from "vitest";
import { formatCents, parseCents } from "./money";

describe("parseCents", () => {
  it.each([
    ["1.234,56", 123456],
    ["1234,56", 123456],
    ["1.234", 123400],
    ["1.234.567,89", 123456789],
    ["10,5", 1050],
    ["0", 0],
    ["0,00", 0],
    ["007", 700],
    [" 12,50 ", 1250],
    ["R$ 12,50", 1250],
    ["R$\u00a012,50", 1250],
    // Values that floating point multiplication gets wrong.
    ["1,15", 115],
    ["19,99", 1999],
    ["8,2", 820],
    ["999999999,99", 99999999999],
  ])("reads %j as %i", (text, cents) => {
    expect(parseCents(text)).toBe(cents);
  });

  it.each([
    "",
    "   ",
    "-1",
    "-1,00",
    "1,234",
    "0,005",
    "12.34",
    "1.23,45",
    "12.3456",
    "1234.567",
    ".123",
    "1,",
    ",50",
    "1,2,3",
    "1 234",
    "1e3",
    "0x10",
    "NaN",
    "R$",
    "dez",
    "１２",
    "1234567890",
  ])("refuses %j", (text) => {
    expect(parseCents(text)).toBeNull();
  });
});

describe("formatCents", () => {
  it.each([
    [0, "0,00"],
    [5, "0,05"],
    [50, "0,50"],
    [123456, "1.234,56"],
    [100000, "1.000,00"],
    [12345678901, "123.456.789,01"],
  ])("writes %i as %j", (cents, text) => {
    expect(formatCents(cents)).toBe(text);
    expect(parseCents(text)).toBe(cents);
  });
});
