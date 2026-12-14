export const PIX_KEY_TYPES = [
  "cpf",
  "cnpj",
  "email",
  "phone",
  "random",
] as const;

export type PixKeyType = (typeof PIX_KEY_TYPES)[number];

const AREA_CODES = new Set(
  (
    "11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 " +
    "41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 " +
    "71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99"
  ).split(" "),
);

/**
 * Returns the key as the Pix directory (DICT) stores it, or null when it is not
 * valid for the type. It does not check that the key exists.
 */
export function normalizePixKey(type: PixKeyType, text: string): string | null {
  const key = text.trim();
  switch (type) {
    case "cpf":
      return cpf(key);
    case "cnpj":
      return cnpj(key);
    case "email":
      return email(key);
    case "phone":
      return phone(key);
    case "random":
      return /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(key)
        ? key.toLowerCase()
        : null;
  }
}

function cpf(key: string) {
  if (!/^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(key)) return null;
  const digits = key.replace(/\D/g, "");
  return hasCheckDigits(digits, 11) ? digits : null;
}

// Since 2026, the first 12 characters of a CNPJ can also be letters.
function cnpj(key: string) {
  const pattern = /^[\dA-Z]{2}\.?[\dA-Z]{3}\.?[\dA-Z]{3}\/?[\dA-Z]{4}-?\d{2}$/i;
  if (!pattern.test(key)) return null;
  const characters = key.replace(/[./-]/g, "").toUpperCase();
  return hasCheckDigits(characters, 9) ? characters : null;
}

/**
 * Modulo 11 with weights that grow from right to left, from 2 to `maxWeight`,
 * and start again. A letter is worth its ASCII code minus 48, as a digit is.
 */
function hasCheckDigits(key: string, maxWeight: number) {
  // Repeated digits pass the calculation, but no document has them.
  if (/^(.)\1*$/.test(key)) return false;

  const digitFor = (base: string) => {
    const sum = [...base]
      .reverse()
      .reduce(
        (total, character, index) =>
          total +
          (character.charCodeAt(0) - 48) * (2 + (index % (maxWeight - 1))),
        0,
      );
    const rest = sum % 11;
    return String(rest < 2 ? 0 : 11 - rest);
  };
  const base = key.slice(0, -2);
  const first = digitFor(base);
  return key === base + first + digitFor(base + first);
}

// 77 is the limit of the directory.
function email(key: string) {
  const pattern =
    /^[a-z\d_%+'&*=?^`{|}~!#$/-]+(\.[a-z\d_%+'&*=?^`{|}~!#$/-]+)*@([a-z\d]([a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/;
  const address = key.toLowerCase();
  return address.length <= 77 && pattern.test(address) ? address : null;
}

// Only mobile numbers can be a key: 9 digits that start with 9.
function phone(key: string) {
  if (!/^\+?[\d\s().-]+$/.test(key)) return null;
  const digits = key.replace(/\D/g, "");
  const national =
    digits.length === 13 && digits.startsWith("55") ? digits.slice(2) : digits;
  if (key.startsWith("+") && national === digits) return null;
  return /^\d{2}9\d{8}$/.test(national) && AREA_CODES.has(national.slice(0, 2))
    ? `+55${national}`
    : null;
}
