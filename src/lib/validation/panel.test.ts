import { describe, expect, it } from "vitest";
import {
  addressSchema,
  packageSchema,
  procedureSchema,
  professionalSchema,
  authorNameSchema,
  clientSearchSchema,
  dateSchema,
  newClientSchema,
  priceSchema,
  receptionBookingSchema,
  receptionMessageSchema,
} from "./panel";

const id = "3f0c1f39-6c58-4a0e-8f3f-1f5f3f0c1f39";

describe("dateSchema", () => {
  it("accepts a date", () => {
    expect(dateSchema.safeParse("2026-12-29").success).toBe(true);
  });

  it.each(["", "2026-02-30", "29/12/2026", "1999-12-31", "9999-12-31", 1])(
    "refuses %j",
    (value) => {
      expect(dateSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe("receptionMessageSchema", () => {
  it("takes up to 1000 characters, with lines", () => {
    expect(receptionMessageSchema.parse(" Oi!\nTudo bem? ")).toBe(
      "Oi!\nTudo bem?",
    );
    expect(receptionMessageSchema.parse("a".repeat(1000))).toHaveLength(1000);
  });

  it.each(["", " \n\t ", "a".repeat(1001), "a\u0000b", null])(
    "refuses %j",
    (value) => {
      expect(receptionMessageSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe("names", () => {
  it("have one line and up to 80 characters", () => {
    expect(authorNameSchema.parse(" Ana ")).toBe("Ana");
    for (const value of [" ", "Ana\nBia", "a".repeat(81)]) {
      expect(authorNameSchema.safeParse(value).success).toBe(false);
    }
  });

  it("can be searched without any text", () => {
    expect(clientSearchSchema.parse("  ")).toBe("");
    expect(clientSearchSchema.safeParse("a".repeat(81)).success).toBe(false);
  });
});

describe("newClientSchema", () => {
  const client = { name: "Pessoa Fictícia", phone: "(11) 90000-0099" };

  it("accepts a name and a phone", () => {
    expect(newClientSchema.parse(client)).toEqual(client);
  });

  it.each([
    { ...client, name: " " },
    { ...client, phone: "" },
    { ...client, phone: "(11) 90-----" },
    { ...client, phone: "a@example.com" },
    { ...client, phone: "1".repeat(21) },
    { ...client, storeId: id },
  ])("refuses %j", (value) => {
    expect(newClientSchema.safeParse(value).success).toBe(false);
  });
});

describe("receptionBookingSchema", () => {
  const booking = {
    client: { id },
    procedureId: id,
    professionalId: id,
    startsAt: "2026-12-29T13:00:00.000Z",
  };

  it("never lets the browser choose the origin or the status", () => {
    expect(
      receptionBookingSchema.parse({
        ...booking,
        source: "agent",
        status: "confirmed",
        storeId: id,
      }),
    ).toEqual(booking);
  });

  it.each([
    { client: null },
    { client: { id: "1" } },
    { client: { id, name: "Ana", phone: "(11) 90000-0099" } },
    { procedureId: "" },
    { startsAt: "2026-12-29T10:00" },
    { startsAt: "amanhã" },
  ])("refuses %j", (change) => {
    const value = { ...booking, ...change };
    expect(receptionBookingSchema.safeParse(value).success).toBe(false);
  });
});

describe("priceSchema", () => {
  it.each([
    ["150", 15_000],
    ["150,00", 15_000],
    ["R$ 1.350,00", 135_000],
    ["1", 100],
    ["99999,99", 9_999_999],
  ])("reads %j", (text, cents) => {
    expect(priceSchema.parse(text)).toBe(cents);
  });

  it.each(["", "0", "0,99", "-1", "abc", "100000", "1e5", "9".repeat(31), 150])(
    "refuses %j",
    (value) => {
      expect(priceSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe("the catalog", () => {
  const procedure = {
    name: "Peeling",
    durationMin: 60,
    price: "150",
    professionalIds: [id],
  };
  const professional = {
    name: "Ana",
    roleLabel: "Biomédica",
    procedureIds: [id],
  };
  const pack = {
    name: "Verão",
    procedureId: id,
    sessionsTotal: 10,
    price: "900",
  };
  const address = {
    addressLine: "Rua Exemplo, 1",
    addressDistrict: "",
    addressReference: "",
  };

  it.each([
    [procedureSchema, procedure, { name: "é".repeat(60) }],
    [procedureSchema, procedure, { durationMin: 5 }],
    [procedureSchema, procedure, { durationMin: 45 }],
    [procedureSchema, procedure, { durationMin: 480 }],
    [procedureSchema, procedure, { professionalIds: [] }],
    [professionalSchema, professional, { roleLabel: " " }],
    [professionalSchema, professional, { roleLabel: "x".repeat(40) }],
    [packageSchema, pack, { sessionsTotal: 2 }],
    [packageSchema, pack, { sessionsTotal: 50 }],
    [addressSchema, address, { addressLine: "x".repeat(120) }],
    [addressSchema, address, { addressDistrict: "x".repeat(60) }],
    [addressSchema, address, { addressReference: "x".repeat(120) }],
  ])("accepts the limits (%#)", (schema, value, change) => {
    expect(schema.safeParse({ ...value, ...change }).success).toBe(true);
  });

  it.each([
    [procedureSchema, procedure, { name: "   " }],
    [procedureSchema, procedure, { name: "x".repeat(61) }],
    [procedureSchema, procedure, { name: "a\u200Bb" }],
    [procedureSchema, procedure, { durationMin: 0 }],
    [procedureSchema, procedure, { durationMin: 42 }],
    [procedureSchema, procedure, { durationMin: 7.5 }],
    [procedureSchema, procedure, { durationMin: 485 }],
    [procedureSchema, procedure, { durationMin: "60" }],
    [procedureSchema, procedure, { durationMin: NaN }],
    [procedureSchema, procedure, { price: "0,99" }],
    [professionalSchema, professional, { roleLabel: "x".repeat(41) }],
    [packageSchema, pack, { sessionsTotal: 1 }],
    [packageSchema, pack, { sessionsTotal: 2.5 }],
    [packageSchema, pack, { sessionsTotal: 51 }],
    [packageSchema, pack, { procedureId: "" }],
    [addressSchema, address, { addressLine: "" }],
    [addressSchema, address, { addressLine: "x".repeat(121) }],
    [addressSchema, address, { addressDistrict: "x".repeat(61) }],
    [addressSchema, address, { addressReference: "x".repeat(121) }],
  ])("says in Portuguese what is wrong (%#)", (schema, value, change) => {
    const { error } = schema.safeParse({ ...value, ...change });
    const [field] = Object.keys(change);
    const issue = error?.issues.find(({ path }) => path[0] === field);
    expect(issue?.message).toMatch(/^(Use|Digite|Escolha|Remova) /);
  });
});
