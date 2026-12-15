// Control characters, broken surrogate pairs, and characters that hide text or
// change its direction. With them, two names can look equal, or a text can read
// differently from what it is. U+200D stays out: composed emojis need it.
const INVALID =
  /[\p{Cc}\p{Cs}\u061C\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/u;

/** The only rule for characters in a text that the store writes. */
export function hasInvalidCharacters(
  value: string,
  { multiline = false } = {},
): boolean {
  return INVALID.test(multiline ? value.replace(/[\n\t]/g, "") : value);
}

/** Arguments of `refine` for `hasInvalidCharacters`. */
export const validCharacters = (options?: { multiline: boolean }) =>
  [
    (value: string) => !hasInvalidCharacters(value, options),
    "Remova os caracteres inválidos.",
  ] as const;

/** Arguments of `refine`. Counts characters as PostgreSQL does, not UTF-16 units. */
export const maxLength = (max: number) =>
  [
    (value: string) => [...value].length <= max,
    `Use até ${max} caracteres.`,
  ] as const;
