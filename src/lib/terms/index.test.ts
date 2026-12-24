import { afterEach, describe, expect, it, vi } from "vitest";
import { getTerms, type TermKey } from ".";
import data from "./segments.json";

afterEach(() => {
  vi.unstubAllEnvs();
});

const names = Object.keys(data.segmentos);

describe("segments.json", () => {
  it("has the three segments, and the default is one of them", () => {
    expect(names).toEqual(["estetica", "odonto", "vet"]);
    expect(names).toContain(data.padrao);
  });

  it("has the same keys, types and values to fill in every segment", () => {
    const shape = (terms: object) =>
      Object.entries(terms).map(([key, term]) => [
        key,
        Array.isArray(term) ? "list" : typeof term,
        // The name of the pet exists only for the vet.
        String(term)
          .match(/\{\w+\}/g)
          ?.filter((name) => name !== "{pet}") ?? [],
      ]);

    const [first, ...others] = Object.values(data.segmentos).map(shape);
    for (const other of others) expect(other).toEqual(first);
  });
});

describe("t", () => {
  it.each([
    ["estetica", "cliente", "sessão 4 de 10", "Ana"],
    ["odonto", "paciente", "etapa 4 de 10", "Ana"],
    ["vet", "tutor", "dose 4 de 10", "Rex · Ana"],
  ])("answers for %s", (segment, client, session, onSchedule) => {
    const { t } = getTerms(segment);

    expect(t("cliente")).toBe(client);
    expect(t("sessao_de", { n: 4, total: 10 })).toBe(session);
    expect(t("nome_na_agenda", { cliente: "Ana", pet: "Rex" })).toBe(
      onSchedule,
    );
    expect(t("mensagem_para", { nome: "Ana" })).toBe("Mensagem para Ana");
  });

  it.each(names)("answers a list for %s", (segment) => {
    const suggestions: string[] = getTerms(segment).t("sugestoes_demo");

    expect(suggestions).toHaveLength(3);
    expect(suggestions).toEqual(
      data.segmentos[segment as keyof typeof data.segmentos].sugestoes_demo,
    );
  });

  it("keeps the braces and the patterns of a value", () => {
    const { t } = getTerms("vet");

    expect(t("nome_na_agenda", { cliente: "$& $1", pet: "{cliente}" })).toBe(
      "{cliente} · $& $1",
    );
  });
});

describe("mistakes", () => {
  // The types refuse them, but the segment comes from the database.
  const unknown = "nao_existe" as TermKey;

  it.each(["", "pet", "constructor", "__proto__"])(
    "fails for the unknown segment %j",
    (segment) => {
      expect(() => getTerms(segment)).toThrow("Unknown segment");
    },
  );

  it("fails for an unknown key and for a missing value", () => {
    const { t } = getTerms("estetica");

    expect(() => t(unknown)).toThrow("Unknown term: nao_existe");
    expect(() => t("constructor" as TermKey)).toThrow("Unknown term");
    expect(() => t("sessao_de", { n: 4 })).toThrow("Missing value: total");
  });

  it("uses the default segment in production", () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(getTerms("pet").t("atendimento")).toBe("sessão");
    expect(getTerms("constructor").t("cliente")).toBe("cliente");
    expect(getTerms("vet").t(unknown)).toBe("nao_existe");
    expect(getTerms("vet").t("sessao_de", { n: 4 })).toBe("dose 4 de ");
  });
});
