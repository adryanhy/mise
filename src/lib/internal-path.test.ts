import { describe, expect, it } from "vitest";
import { internalPath } from "./internal-path";

describe("internalPath", () => {
  it.each([
    ["/", "/"],
    ["/pedidos", "/pedidos"],
    ["/pedidos?dia=2026-12-14&x=%2F", "/pedidos?dia=2026-12-14&x=%2F"],
    ["/a/../b", "/b"],
    ["/pedidos#topo", "/pedidos"],
    ["/?next=https://example.com", "/?next=https://example.com"],
  ])("keeps %j", (value, expected) => {
    expect(internalPath(value)).toBe(expected);
  });

  it.each([
    "https://example.com",
    "//example.com",
    "///example.com",
    "/\\example.com",
    "\\\\example.com",
    "/\t/example.com",
    "/\n/example.com",
    "/.//example.com",
    "/a/..//example.com",
    "javascript:alert(1)",
    " /pedidos",
    "pedidos",
    "",
    undefined,
    null,
    ["/pedidos"],
  ])("replaces %j with the home page", (value) => {
    expect(internalPath(value)).toBe("/");
  });
});
