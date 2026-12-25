// "1234", "1.234", "1234,5" or "1.234,56", with or without "R$".
const AMOUNT = /^(?:R\$\s*)?(\d{1,9}|\d{1,3}(?:\.\d{3}){1,2})(?:,(\d{1,2}))?$/;

/**
 * Reads an amount in reais as cents, or returns null when the text is not one.
 * It only handles digits, so no value ever becomes a floating point number.
 */
export function parseCents(text: string): number | null {
  const match = AMOUNT.exec(text.trim());
  if (!match) return null;

  const [, reais = "", cents = ""] = match;
  return Number(reais.replaceAll(".", "") + cents.padEnd(2, "0"));
}

/** Writes an amount as `parseCents` reads it: 123456 becomes "1.234,56". */
export function formatCents(cents: number): string {
  const digits = String(cents).padStart(3, "0");
  const reais = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ".");
  return `${reais},${digits.slice(-2)}`;
}

const PRICE = /R\$\s*(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?/g;

/** True when the text has prices, and all of them are in `prices`, in cents. */
export function quotesOnly(text: string, prices: Set<number>): boolean {
  const quoted = text.match(PRICE) ?? [];
  return (
    quoted.length > 0 && quoted.every((price) => prices.has(parseCents(price)!))
  );
}
