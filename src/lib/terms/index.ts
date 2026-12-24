import data from "./segments.json";

type Terms = (typeof data.segmentos)[keyof typeof data.segmentos];

export type Segment = keyof typeof data.segmentos;
export type TermKey = keyof Terms;
export type TermVars = Partial<
  Record<"n" | "total" | "cliente" | "pet" | "nome", string | number>
>;
/** A text, or a list of texts for the keys that have one. */
export type Term<K extends TermKey> = Terms[K] extends string
  ? string
  : string[];

const segments: Record<
  string,
  Record<string, string | string[]>
> = data.segmentos;
const fallback = segments[data.padrao]!;

/** For the pages without a store, such as the login. */
export const DEFAULT_SEGMENT = data.padrao;

/**
 * The words of the interface that change with the segment. A mistake in the code
 * or in the store fails in development and in tests. In production, the default
 * segment answers instead, because a wrong word is better than a broken page.
 */
export function getTerms(segment: string) {
  const known = Object.hasOwn(segments, segment);
  if (!known) report(`Unknown segment: ${segment}`);
  const terms = known ? segments[segment]! : fallback;

  return {
    t<K extends TermKey>(key: K, vars: TermVars = {}): Term<K> {
      const own = Object.hasOwn(terms, key);
      if (!own) report(`Unknown term: ${key}`);
      const term = own
        ? terms[key]!
        : Object.hasOwn(fallback, key)
          ? fallback[key]!
          : key;
      const result =
        typeof term === "string"
          ? fill(term, vars)
          : term.map((text) => fill(text, vars));
      return result as Term<K>;
    },
  };
}

/** One pass, so that braces inside a value, such as a name, stay as they are. */
function fill(text: string, vars: TermVars): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = Object.hasOwn(vars, name)
      ? vars[name as keyof TermVars]
      : undefined;
    if (value === undefined) report(`Missing value: ${name}`);
    return String(value ?? "");
  });
}

function report(message: string): void {
  if (process.env.NODE_ENV !== "production") throw new Error(message);
}
