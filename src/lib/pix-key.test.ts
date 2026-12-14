import { describe, expect, it } from "vitest";
import { normalizePixKey, type PixKeyType } from "./pix-key";

// Every key here is a well-known public example or made up.
const UUID = "123e4567-e89b-12d3-a456-426655440000";

describe("normalizePixKey", () => {
  it.each<[PixKeyType, string, string]>([
    ["cpf", "529.982.247-25", "52998224725"],
    ["cpf", " 52998224725 ", "52998224725"],
    ["cpf", "111.444.777-35", "11144477735"],
    ["cpf", "000.000.001-91", "00000000191"],
    ["cnpj", "11.222.333/0001-81", "11222333000181"],
    ["cnpj", "11222333000181", "11222333000181"],
    // Example of the Brazilian tax authority for the format with letters.
    ["cnpj", "12.ABC.345/01DE-35", "12ABC34501DE35"],
    ["cnpj", "12abc34501de35", "12ABC34501DE35"],
    ["email", " Loja.Doce+pix@Example.COM ", "loja.doce+pix@example.com"],
    ["phone", "+5511912345678", "+5511912345678"],
    ["phone", "(11) 91234-5678", "+5511912345678"],
    ["phone", "55 11 91234-5678", "+5511912345678"],
    ["phone", "+55 (11) 91234.5678", "+5511912345678"],
    // 55 is also an area code.
    ["phone", "55912345678", "+5555912345678"],
    ["random", UUID, UUID],
    ["random", UUID.toUpperCase(), UUID],
  ])("accepts the %s %j", (type, text, key) => {
    expect(normalizePixKey(type, text)).toBe(key);
    expect(normalizePixKey(type, key)).toBe(key);
  });

  it.each<[PixKeyType, string]>([
    ["cpf", ""],
    ["cpf", "529.982.247-24"],
    ["cpf", "529.982.247-15"],
    ["cpf", "111.111.111-11"],
    ["cpf", "000.000.000-00"],
    ["cpf", "5299822472"],
    ["cpf", "529982247250"],
    ["cpf", "52998224725x"],
    ["cpf", "５２９９８２２４７２５"],
    ["cnpj", ""],
    ["cnpj", "11.222.333/0001-80"],
    ["cnpj", "11.222.333/0001-71"],
    ["cnpj", "12ABC34501DE34"],
    ["cnpj", "12ABC34501DF35"],
    ["cnpj", "12ABC34501DEA5"],
    ["cnpj", "00000000000000"],
    ["cnpj", "1122233300018"],
    ["cnpj", "112223330001811"],
    ["cnpj", "52998224725"],
    ["email", ""],
    ["email", "loja"],
    ["email", "loja@example"],
    ["email", "loja@@example.com"],
    ["email", "lo ja@example.com"],
    ["email", ".loja@example.com"],
    ["email", "loja@example.com\nbcc@example.com"],
    ["email", `${"a".repeat(66)}@example.com`],
    ["phone", ""],
    ["phone", "912345678"],
    ["phone", "(10) 91234-5678"],
    ["phone", "(11) 1234-5678"],
    ["phone", "(11) 81234-5678"],
    ["phone", "+1 11 91234-5678"],
    ["phone", "+11 91234-5678"],
    ["phone", "(11) 91234-56789"],
    ["phone", "11 91234-5678 ramal 2"],
    ["random", ""],
    ["random", UUID.replaceAll("-", "")],
    ["random", `{${UUID}}`],
    ["random", UUID.replace("a", "g")],
    ["random", `${UUID}0`],
  ])("refuses the %s %j", (type, text) => {
    expect(normalizePixKey(type, text)).toBeNull();
  });

  it("accepts an e-mail with exactly 77 characters", () => {
    const key = `${"a".repeat(65)}@example.com`;
    expect(key).toHaveLength(77);
    expect(normalizePixKey("email", key)).toBe(key);
  });
});
