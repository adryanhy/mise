const BASE = "http://internal.invalid";

/**
 * Keeps a redirect inside this site. Anything that a browser could read as
 * another address becomes the home page.
 */
export function internalPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  if (!URL.canParse(value, BASE)) return "/";

  const { origin, pathname, search } = new URL(value, BASE);
  // "/.//host" has the right origin, but its normalized path starts with "//".
  if (origin !== BASE || pathname.startsWith("//")) return "/";
  return pathname + search;
}
