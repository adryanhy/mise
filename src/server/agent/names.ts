import "server-only";

export type Catalog = {
  professionals: { name: string }[];
  procedures: { name: string }[];
};

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const wordsOf = (text: string) => plain(text).match(/[\p{L}\d]+/gu) ?? [];
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const TITLE = /^(?:Dra?|Doutora?)\.?\s+/;
const NAME = "\\p{Lu}\\p{Ll}+";
/** "Dra. Paula" and "com a Paula". Without the article it can be anything. */
const PERSON = new RegExp(
  `(?:\\b(?:Dra?|Doutora?)\\.?|\\b[Cc]om (?:a|o))\\s+(?:Dra?\\.?\\s+)?(${NAME})`,
  "gu",
);
/** The names in "Posso agendar Laser, terça-feira, 29/12, às 10:00, com Ana?". */
const QUESTION =
  /[Pp]osso (?:agendar|confirmar|cancelar) (\p{Lu}[^,?]*),[^?]*?\bcom (?:a |o )?(\p{Lu}[^,?]*)\?/gu;

/**
 * Compares the names in the answer of the model with the catalog. Takes away a
 * surname that is not there, and returns null when a professional, or the
 * procedure of a question, does not exist. `known` has other texts whose names
 * are fine, such as what the client wrote.
 */
export function checkNames(
  text: string,
  { professionals, procedures }: Catalog,
  known: string[],
): string | null {
  const people = professionals.map(({ name }) => name);
  const offered = procedures.map(({ name }) => name);
  const catalog = [...people, ...offered];
  const inCatalog = new Set(catalog.flatMap(wordsOf));
  const allowed = new Set([...catalog, ...known].flatMap(wordsOf));

  // The longest first, for when one name is the start of another.
  const names = [
    ...new Set(people.flatMap((name) => [name, name.replace(TITLE, "")])),
  ].sort((a, b) => b.length - a.length);
  const checked = names.length
    ? text.replace(
        new RegExp(
          `(?<!\\p{L})(${names.map(escape).join("|")})((?: (?:d[aeo]s? )?${NAME})+)(?!\\p{L})`,
          "gu",
        ),
        (found, name: string, surname: string) =>
          wordsOf(surname).some((word) => inCatalog.has(word)) ? found : name,
      )
    : text;

  for (const [, name] of checked.matchAll(PERSON)) {
    if (!allowed.has(plain(name!))) return null;
  }
  const mentions = (part: string, all: string[]) =>
    all.some((name) =>
      ` ${wordsOf(part).join(" ")} `.includes(` ${wordsOf(name).join(" ")} `),
    );
  for (const [, procedure, person] of checked.matchAll(QUESTION)) {
    if (!mentions(procedure!, offered) || !mentions(person!, names))
      return null;
  }
  return checked;
}
