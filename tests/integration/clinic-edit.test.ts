import { randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { businessInstant } from "@/lib/business-date";
import { runAgent } from "@/server/agent/run";
import {
  getClinic,
  getEditableCatalog,
  listPackages,
  listProcedures,
  listProfessionals,
} from "@/server/clinic/catalog";
import {
  createPackage,
  createProcedure,
  createProfessional,
  deletePackage,
  deleteProcedure,
  deleteProfessional,
  setProcedureActive,
  setProfessionalActive,
  updateAddress,
  updatePackage,
  updateProcedure,
  updateProfessional,
} from "@/server/clinic/edit";
// eslint-disable-next-line no-restricted-imports -- closes the pool that withUserStore leaves open
import { getDb } from "@/server/db";
import { resetStore } from "@/server/demo/reset";
import { bookByReception } from "@/server/panel/agenda";
import { setStatus } from "@/server/schedule/book";
import { freeSlots } from "@/server/schedule/slots";
import { StoreAccessError, withUserStore, type Tx } from "@/server/with-store";
import { createLocalAdminClient } from "../../prisma/local-admin";

/** Both have the example, but neither is a demo. */
const real = { id: randomUUID(), userId: randomUUID() };
const other = { id: randomUUID(), userId: randomUUID() };
const { userId } = real;
const ids = [real.id, other.id];
/** A Tuesday. */
const NOW = businessInstant("2026-12-22", "10:12");
const DAY = "2026-12-29";

const OK = { ok: true };
const NOT_FOUND = { ok: false, error: "NOT_FOUND" };
const HAS_APPOINTMENTS = { ok: false, error: "HAS_APPOINTMENTS" };
const invalid = (...fields: string[]) => ({
  ok: false,
  error: "INVALID",
  fields: Object.fromEntries(
    fields.map((field) => [field, expect.any(String) as string]),
  ),
});

let admin: PrismaClient;

async function clear() {
  const where = { storeId: { in: ids } };
  await admin.message.deleteMany({ where });
  await admin.conversation.deleteMany({ where });
  await admin.appointment.deleteMany({ where });
  await admin.client.deleteMany({ where });
  await admin.package.deleteMany({ where });
  await admin.procedureProfessional.deleteMany({ where });
  await admin.procedure.deleteMany({ where });
  await admin.professional.deleteMany({ where });
  await admin.storeWeekday.deleteMany({ where });
  await admin.storeMember.deleteMany({ where });
  await admin.store.deleteMany({ where: { id: { in: ids } } });
}

const setDemo = (isDemo: boolean) =>
  admin.store.updateMany({ where: { id: { in: ids } }, data: { isDemo } });

/** Every row that these functions can reach. */
async function rowsOf(storeId: string) {
  const own = { where: { storeId } };
  const byId = { ...own, orderBy: { id: "asc" as const } };
  return {
    store: await admin.store.findUnique({ where: { id: storeId } }),
    professionals: await admin.professional.findMany(byId),
    procedures: await admin.procedure.findMany(byId),
    pairs: await admin.procedureProfessional.findMany({
      ...own,
      orderBy: [{ procedureId: "asc" }, { professionalId: "asc" }],
    }),
    packages: await admin.package.findMany(byId),
    clients: await admin.client.findMany(byId),
    appointments: await admin.appointment.findMany(byId),
    messages: await admin.message.findMany(byId),
  };
}

const procedureOf = async (name: string, { id: storeId } = real) =>
  (await admin.procedure.findFirstOrThrow({ where: { storeId, name } })).id;
const professionalOf = async (name: string, { id: storeId } = real) =>
  (await admin.professional.findFirstOrThrow({ where: { storeId, name } })).id;
const pairOf = (procedureId: string, professionalId: string) =>
  admin.procedureProfessional.findFirst({
    where: { procedureId, professionalId },
    select: { active: true },
  });
const offered = async (id: string) =>
  (await listProcedures(userId)).find((item) => item.id === id);
const slots = (procedureId: string, professionalId?: string) =>
  freeSlots(userId, { procedureId, professionalId, date: DAY }, NOW);

/** Books at 10:00 of DAY for Beatriz. */
async function reserve(procedureId: string, professionalId: string) {
  const { id } = await admin.client.findFirstOrThrow({
    where: { storeId: real.id, name: "Beatriz Lima" },
  });
  return bookByReception(
    userId,
    {
      client: { id },
      procedureId,
      professionalId,
      startsAt: businessInstant(DAY, "10:00").toISOString(),
    },
    NOW,
  );
}

const peeling = {
  name: "  Peeling  ",
  durationMin: 45,
  price: "R$ 1.250,50",
};

/** A new procedure of Juliana, without appointments. */
async function newProcedure() {
  const juliana = await professionalOf("Juliana");
  const result = await createProcedure(userId, {
    ...peeling,
    professionalIds: [juliana],
  });
  if (!result.ok) throw new Error(result.error);
  return { id: result.id, juliana };
}

beforeAll(async () => {
  admin = createLocalAdminClient();
  for (const { id, userId } of [real, other]) {
    await admin.store.create({
      data: { id, name: "Exemplo", members: { create: { userId } } },
    });
  }
});

beforeEach(async () => {
  vi.stubEnv("DEMO_MODE", "true");
  await setDemo(true);
  expect(await resetStore(userId, NOW)).toEqual(OK);
  expect(await resetStore(other.userId, NOW)).toEqual(OK);
  await setDemo(false);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await clear();
  await Promise.all([admin.$disconnect(), getDb().$disconnect()]);
});

describe("every function", () => {
  const id = randomUUID();
  const procedure = { ...peeling, professionalIds: [] };
  const professional = { name: "X", roleLabel: "X", procedureIds: [id] };
  const pack = { name: "X", procedureId: id, sessionsTotal: 2, price: "10" };

  it("refuses a user without a store", async () => {
    const nobody = randomUUID();
    for (const call of [
      () => createProcedure(nobody, procedure),
      () => updateProcedure(nobody, id, {}),
      () => setProcedureActive(nobody, id, false),
      () => deleteProcedure(nobody, id),
      () => createProfessional(nobody, professional),
      () => updateProfessional(nobody, id, professional),
      () => setProfessionalActive(nobody, id, false),
      () => deleteProfessional(nobody, id),
      () => createPackage(nobody, pack),
      () => updatePackage(nobody, id, pack),
      () => deletePackage(nobody, id),
      () =>
        updateAddress(nobody, {
          addressLine: "Rua Exemplo, 1",
          addressDistrict: "",
          addressReference: "",
        }),
    ]) {
      await expect(call()).rejects.toThrow(StoreAccessError);
    }
  });

  it("finds nothing of another store, and changes nothing there", async () => {
    const before = await rowsOf(other.id);
    const own = await rowsOf(real.id);
    const theirs = await procedureOf("Drenagem", other);
    const juliana = await professionalOf("Juliana", other);
    const { id: theirPackage } = before.packages[0]!;
    const mine = await procedureOf("Drenagem");

    for (const result of [
      await updateProcedure(userId, theirs, { name: "X" }),
      await setProcedureActive(userId, theirs, false),
      await deleteProcedure(userId, theirs),
      await updateProfessional(userId, juliana, {
        ...professional,
        procedureIds: [mine],
      }),
      await setProfessionalActive(userId, juliana, false),
      await deleteProfessional(userId, juliana),
      await updatePackage(userId, theirPackage, { ...pack, procedureId: mine }),
      await deletePackage(userId, theirPackage),
    ]) {
      expect(result).toEqual(NOT_FOUND);
    }
    // Neither can an own row point to a row of the other store.
    expect(
      await createProcedure(userId, {
        ...procedure,
        professionalIds: [juliana],
      }),
    ).toEqual(invalid("professionalIds"));
    expect(
      await updateProcedure(userId, mine, { professionalIds: [juliana] }),
    ).toEqual(invalid("professionalIds"));
    expect(
      await createProfessional(userId, {
        ...professional,
        procedureIds: [mine, theirs],
      }),
    ).toEqual(invalid("procedureIds"));
    expect(
      await createPackage(userId, { ...pack, procedureId: theirs }),
    ).toEqual(invalid("procedureId"));
    expect(
      await updatePackage(userId, own.packages[0]!.id, {
        ...pack,
        procedureId: theirs,
      }),
    ).toEqual(invalid("procedureId"));

    expect(await rowsOf(other.id)).toEqual(before);
    expect(await rowsOf(real.id)).toEqual(own);
  });

  it.each([undefined, null, "", "1", {}, "' OR 1=1"])(
    "finds nothing with the id %j",
    async (bad) => {
      for (const result of [
        await updateProcedure(userId, bad, {}),
        await setProcedureActive(userId, bad, false),
        await deleteProcedure(userId, bad),
        await updateProfessional(userId, bad, professional),
        await setProfessionalActive(userId, bad, false),
        await deleteProfessional(userId, bad),
        await updatePackage(userId, bad, pack),
        await deletePackage(userId, bad),
      ]) {
        expect(result).toEqual(NOT_FOUND);
      }
    },
  );
});

describe("the procedures of a real store", () => {
  it("are created and booked, with the text cleaned", async () => {
    const { id, juliana } = await newProcedure();

    expect(await offered(id)).toEqual({
      id,
      name: "Peeling",
      durationMin: 45,
      priceCents: 125_050,
      professionalIds: [juliana],
    });
    expect(await slots(id)).not.toEqual([]);
    expect(await reserve(id, juliana)).toMatchObject(OK);
  });

  it("change only the fields that came", async () => {
    const { id, juliana } = await newProcedure();
    expect(await updateProcedure(userId, id, { price: "150" })).toEqual(OK);
    expect(await updateProcedure(userId, id, { name: "Outro" })).toEqual(OK);

    expect(await offered(id)).toEqual({
      id,
      name: "Outro",
      durationMin: 45,
      priceCents: 15_000,
      professionalIds: [juliana],
    });
  });

  it("keep the end of the appointments when the duration changes", async () => {
    const id = await procedureOf("Drenagem");
    const juliana = await professionalOf("Juliana");
    expect(await reserve(id, juliana)).toMatchObject(OK);
    const before = (await rowsOf(real.id)).appointments;

    expect(await updateProcedure(userId, id, { durationMin: 120 })).toEqual(OK);

    expect((await rowsOf(real.id)).appointments).toEqual(before);
    // The new duration: until the appointment at 10:00 there is only one hour.
    const times = (await slots(id, juliana)).map(({ startsAt }) => startsAt);
    expect(times).not.toContain(businessInstant(DAY, "09:00").toISOString());
    expect(times).toContain(businessInstant(DAY, "11:00").toISOString());
  });

  it("refuse what is not valid, field by field, and write nothing", async () => {
    const id = await procedureOf("Drenagem");
    const before = await rowsOf(real.id);
    const bad = { name: " ", durationMin: 42, price: "0,99" };

    expect(
      await createProcedure(userId, { ...bad, professionalIds: [] }),
    ).toEqual(invalid("name", "durationMin", "price"));
    expect(await updateProcedure(userId, id, bad)).toEqual(
      invalid("name", "durationMin", "price"),
    );
    // Neither the store nor the state can come with the fields.
    for (const extra of [{ storeId: other.id }, { active: false }]) {
      expect(await updateProcedure(userId, id, extra)).toEqual(invalid("form"));
    }
    expect(await setProcedureActive(userId, id, "false" as never)).toEqual(
      invalid(),
    );
    expect(await rowsOf(real.id)).toEqual(before);
  });

  it("are not offered while inactive, and the appointments go on", async () => {
    const id = await procedureOf("Drenagem");
    const juliana = await professionalOf("Juliana");
    const booked = await reserve(id, juliana);
    if (!booked.ok) throw new Error(booked.error);
    const before = (await rowsOf(real.id)).appointments;

    expect(await setProcedureActive(userId, id, false)).toEqual(OK);

    expect((await rowsOf(real.id)).appointments).toEqual(before);
    expect(await offered(id)).toBeUndefined();
    expect(await slots(id)).toEqual([]);
    expect(await reserve(id, juliana)).toEqual({
      ok: false,
      error: "NOT_QUALIFIED",
    });
    const packages = await listPackages(userId);
    expect(packages.map(({ procedureId }) => procedureId)).not.toContain(id);
    expect(
      await setStatus(userId, booked.appointmentId, "confirmed", NOW),
    ).toEqual(OK);
    expect(
      await setStatus(userId, booked.appointmentId, "cancelled", NOW),
    ).toEqual(OK);

    expect(await setProcedureActive(userId, id, true)).toEqual(OK);
    expect((await offered(id))?.professionalIds).toEqual([juliana]);
    expect(await slots(id)).not.toEqual([]);
  });

  it("are deleted with their packages, and only them", async () => {
    const before = await rowsOf(real.id);
    const { id } = await newProcedure();
    for (const name of ["5 sessões", "10 sessões"]) {
      expect(
        await createPackage(userId, {
          name,
          procedureId: id,
          sessionsTotal: 5,
          price: "500",
        }),
      ).toMatchObject(OK);
    }

    expect(await deleteProcedure(userId, id)).toEqual(OK);

    expect(await rowsOf(real.id)).toEqual(before);
    expect(await deleteProcedure(userId, id)).toEqual(NOT_FOUND);
  });

  it.each(["confirmed", "cancelled", "missed"] as const)(
    "are not deleted with one %s appointment",
    async (status) => {
      const { id, juliana } = await newProcedure();
      expect(await reserve(id, juliana)).toMatchObject(OK);
      await admin.appointment.updateMany({
        where: { procedureId: id },
        // A long time ago, too.
        data: {
          status,
          startsAt: businessInstant("2020-01-15", "10:00"),
          endsAt: businessInstant("2020-01-15", "10:40"),
        },
      });
      const before = await rowsOf(real.id);

      expect(await deleteProcedure(userId, id)).toEqual(HAS_APPOINTMENTS);
      expect(await deleteProfessional(userId, juliana)).toEqual(
        HAS_APPOINTMENTS,
      );
      expect(await rowsOf(real.id)).toEqual(before);
    },
  );

  it("are booked or deleted, never both", async () => {
    const { id, juliana } = await newProcedure();
    const [booking, deletion] = await Promise.all([
      reserve(id, juliana),
      deleteProcedure(userId, id),
    ]);
    expect(booking.ok).not.toBe(deletion.ok);
  });
});

describe("who does each procedure", () => {
  it("stays inactive with appointments, and comes back", async () => {
    const id = await procedureOf("Drenagem");
    const juliana = await professionalOf("Juliana");
    const camila = await professionalOf("Dra. Camila");
    expect(await reserve(id, juliana)).toMatchObject(OK);
    const { appointments } = await rowsOf(real.id);

    expect(
      await updateProcedure(userId, id, { professionalIds: [camila] }),
    ).toEqual(OK);

    expect(await pairOf(id, juliana)).toEqual({ active: false });
    expect(await pairOf(id, camila)).toEqual({ active: true });
    expect((await rowsOf(real.id)).appointments).toEqual(appointments);
    expect((await offered(id))?.professionalIds).toEqual([camila]);
    expect(await slots(id, juliana)).toEqual([]);
    expect(await reserve(id, juliana)).toEqual({
      ok: false,
      error: "NOT_QUALIFIED",
    });

    expect(
      await updateProcedure(userId, id, { professionalIds: [juliana] }),
    ).toEqual(OK);
    expect(await pairOf(id, juliana)).toEqual({ active: true });
    // Without appointments, it is deleted.
    expect(await pairOf(id, camila)).toBeNull();
  });

  it("changes only in the procedure or professional that is saved", async () => {
    const { id, juliana } = await newProcedure();
    const { pairs } = await rowsOf(real.id);
    const rest = pairs.filter(({ procedureId }) => procedureId !== id);

    expect(await updateProcedure(userId, id, { professionalIds: [] })).toEqual(
      OK,
    );

    expect((await rowsOf(real.id)).pairs).toEqual(rest);
    expect(await pairOf(id, juliana)).toBeNull();
  });

  it("is what the agent tells", async () => {
    const id = await procedureOf("Drenagem");
    const juliana = await professionalOf("Juliana");
    const camila = await professionalOf("Dra. Camila");
    const inactive = await procedureOf("Laser");
    await updateProcedure(userId, id, { professionalIds: [camila] });
    await setProcedureActive(userId, inactive, false);
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("ANTHROPIC_API_KEY", "example-key");
    fetchMock
      .mockImplementationOnce(async () =>
        Response.json({
          content: [
            { type: "tool_use", id: "t1", name: "procedimentos", input: {} },
            {
              type: "tool_use",
              id: "t2",
              name: "horarios_livres",
              input: {
                procedimento_id: id,
                profissional_id: juliana,
                data: DAY,
              },
            },
          ],
          stop_reason: "tool_use",
        }),
      )
      .mockImplementationOnce(async () =>
        Response.json({
          content: [{ type: "text", text: "Certo." }],
          stop_reason: "end_turn",
        }),
      );
    const client = await admin.client.create({
      data: { storeId: real.id, name: "Exemplo", phone: "(11) 90000-0001" },
    });
    const { id: talk } = await admin.conversation.create({
      data: { storeId: real.id, clientId: client.id },
    });

    await runAgent(userId, talk, "O que vocês fazem?", NOW);

    const body = JSON.parse(String(fetchMock.mock.calls.at(-1)![1]?.body)) as {
      messages: { content: { content: string; is_error: boolean }[] }[];
    };
    const [catalog, times] = body.messages.at(-1)!.content;
    const list = JSON.parse(catalog!.content) as {
      procedimento_id: string;
      profissionais: { profissional_id: string }[];
    }[];
    expect(list.map((item) => item.procedimento_id)).not.toContain(inactive);
    expect(
      list
        .find((item) => item.procedimento_id === id)
        ?.profissionais.map((item) => item.profissional_id),
    ).toEqual([camila]);
    expect(times?.is_error).toBe(true);
  });
});

describe("the professionals of a real store", () => {
  const bia = { name: "Bia Exemplo", roleLabel: "Biomédica" };
  const create = async (procedureIds: string[]) => {
    const result = await createProfessional(userId, { ...bia, procedureIds });
    if (!result.ok) throw new Error(result.error);
    return result.id;
  };

  it("are created, changed and deleted", async () => {
    const before = await rowsOf(real.id);
    const drenagem = await procedureOf("Drenagem");
    const laser = await procedureOf("Laser");
    // The same procedure twice counts once.
    const id = await create([drenagem, drenagem]);
    expect(await listProfessionals(userId)).toContainEqual({ id, ...bia });
    expect((await offered(drenagem))?.professionalIds).toContain(id);

    expect(
      await updateProfessional(userId, id, {
        name: "Bia",
        roleLabel: " ",
        procedureIds: [laser],
      }),
    ).toEqual(OK);
    expect(await listProfessionals(userId)).toContainEqual({
      id,
      name: "Bia",
      roleLabel: "",
    });
    expect((await offered(drenagem))?.professionalIds).not.toContain(id);
    expect((await offered(laser))?.professionalIds).toContain(id);

    expect(await deleteProfessional(userId, id)).toEqual(OK);
    expect(await rowsOf(real.id)).toEqual(before);
    expect(await deleteProfessional(userId, id)).toEqual(NOT_FOUND);
  });

  it("need a procedure while active", async () => {
    const drenagem = await procedureOf("Drenagem");
    const id = await create([drenagem]);
    const none = { ...bia, procedureIds: [] };

    expect(await createProfessional(userId, none)).toEqual(
      invalid("procedureIds"),
    );
    expect(await updateProfessional(userId, id, none)).toEqual(
      invalid("procedureIds"),
    );
    expect(await pairOf(drenagem, id)).toEqual({ active: true });

    expect(await setProfessionalActive(userId, id, false)).toEqual(OK);
    expect(await updateProfessional(userId, id, none)).toEqual(OK);
    expect(await setProfessionalActive(userId, id, true)).toEqual(
      invalid("procedureIds"),
    );
  });

  it("are not offered while inactive, and the appointments go on", async () => {
    const id = await procedureOf("Drenagem");
    const juliana = await professionalOf("Juliana");
    expect(await reserve(id, juliana)).toMatchObject(OK);
    const { appointments } = await rowsOf(real.id);

    expect(await setProfessionalActive(userId, juliana, false)).toEqual(OK);

    expect((await rowsOf(real.id)).appointments).toEqual(appointments);
    expect((await listProfessionals(userId)).map(({ id }) => id)).not.toContain(
      juliana,
    );
    expect((await offered(id))?.professionalIds).toEqual([]);
    expect(await slots(id)).toEqual([]);
    expect(await reserve(id, juliana)).toEqual({
      ok: false,
      error: "NOT_QUALIFIED",
    });

    expect(await setProfessionalActive(userId, juliana, true)).toEqual(OK);
    expect((await offered(id))?.professionalIds).toEqual([juliana]);
  });
});

describe("the packages of a real store", () => {
  it("are created, changed and deleted", async () => {
    const before = await rowsOf(real.id);
    const drenagem = await procedureOf("Drenagem");
    const laser = await procedureOf("Laser");
    const data = { name: "Verão", sessionsTotal: 6, price: "900" };
    const created = await createPackage(userId, {
      ...data,
      procedureId: drenagem,
    });
    if (!created.ok) throw new Error(created.error);
    const { id } = created;

    expect(
      await updatePackage(userId, id, {
        ...data,
        sessionsTotal: 8,
        price: "R$ 1.000,00",
        procedureId: laser,
      }),
    ).toEqual(OK);
    expect(await listPackages(userId)).toContainEqual({
      id,
      procedureId: laser,
      name: "Verão",
      sessionsTotal: 8,
      priceCents: 100_000,
    });

    expect(await deletePackage(userId, id)).toEqual(OK);
    expect(await rowsOf(real.id)).toEqual(before);
    expect(await deletePackage(userId, id)).toEqual(NOT_FOUND);
  });

  it("need an active procedure", async () => {
    const procedureId = await procedureOf("Drenagem");
    const { id } = (await listPackages(userId)).find(
      (item) => item.procedureId === procedureId,
    )!;
    const data = { name: "X", sessionsTotal: 2, price: "10", procedureId };
    await setProcedureActive(userId, procedureId, false);
    const before = await rowsOf(real.id);

    expect(await createPackage(userId, data)).toEqual(invalid("procedureId"));
    expect(await updatePackage(userId, id, data)).toEqual(
      invalid("procedureId"),
    );
    expect(await rowsOf(real.id)).toEqual(before);
  });
});

describe("the limits of a store", () => {
  const REPEATED = {
    ok: false,
    error: "INVALID",
    fields: { name: "Já existe um item com esse nome." },
  };
  /** Adds the missing rows, half of them inactive when the table has it. */
  async function fill(
    kind: "procedure" | "professional" | "package",
    total: number,
  ) {
    const own = { storeId: real.id };
    const procedureId = await procedureOf("Drenagem");
    const names = (existing: number) =>
      Array.from({ length: total - existing }, (_, index) => ({
        ...own,
        name: `Item ${index}`,
      }));
    if (kind === "package") {
      await admin.package.createMany({
        data: names(await admin.package.count({ where: own })).map((item) => ({
          ...item,
          procedureId,
          sessionsTotal: 2,
          priceCents: 100,
        })),
      });
    } else if (kind === "procedure") {
      await admin.procedure.createMany({
        data: names(await admin.procedure.count({ where: own })).map(
          (item, index) => ({
            ...item,
            durationMin: 30,
            priceCents: 100,
            active: index % 2 === 0,
          }),
        ),
      });
    } else {
      await admin.professional.createMany({
        data: names(await admin.professional.count({ where: own })).map(
          (item, index) => ({
            ...item,
            roleLabel: "",
            active: index % 2 === 0,
          }),
        ),
      });
    }
  }
  const create = {
    procedure: (name: string) =>
      createProcedure(userId, { ...peeling, name, professionalIds: [] }),
    professional: async (name: string) =>
      createProfessional(userId, {
        name,
        roleLabel: "",
        procedureIds: [await procedureOf("Drenagem")],
      }),
    package: async (name: string) =>
      createPackage(userId, {
        name,
        procedureId: await procedureOf("Drenagem"),
        sessionsTotal: 2,
        price: "10",
      }),
  };

  it.each([
    ["procedure", 100],
    ["professional", 50],
    ["package", 100],
  ] as const)("refuse one %s more than %i", async (kind, max) => {
    await fill(kind, max - 1);
    // Two at the same time for the last place: only one gets it.
    const results = await Promise.all([
      create[kind]("Primeiro"),
      create[kind]("Segundo"),
    ]);
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results).toContainEqual({ ok: false, error: "LIMIT", max });

    const before = await rowsOf(real.id);
    expect(await create[kind]("Terceiro")).toEqual({
      ok: false,
      error: "LIMIT",
      max,
    });
    expect(await rowsOf(real.id)).toEqual(before);
  });

  it("are of each store", async () => {
    await fill("procedure", 100);
    expect(
      await createProcedure(other.userId, { ...peeling, professionalIds: [] }),
    ).toMatchObject(OK);
  });

  it.each(["procedure", "professional", "package"] as const)(
    "refuse a repeated name of a %s, also at the same time",
    async (kind) => {
      const results = await Promise.all([
        create[kind]("Ação de Verão"),
        create[kind]("  AÇÃO de verão "),
      ]);
      expect(results.filter(({ ok }) => ok)).toHaveLength(1);
      expect(results).toContainEqual(REPEATED);
      // "%" and "_" are only characters.
      expect(await create[kind]("Ação_de_Verão")).toMatchObject(OK);
    },
  );

  it("let the same name in another store and in another part", async () => {
    expect(await create.procedure("Verão")).toMatchObject(OK);
    expect(await create.package("Verão")).toMatchObject(OK);
    expect(await create.professional("Verão")).toMatchObject(OK);
    expect(
      await createProcedure(other.userId, {
        ...peeling,
        name: "Verão",
        professionalIds: [],
      }),
    ).toMatchObject(OK);
  });

  it("refuse a repeated name in a change, and write nothing", async () => {
    const drenagem = await procedureOf("Drenagem");
    const juliana = await professionalOf("Juliana");
    const [pack, nextPack] = await listPackages(userId);
    const before = await rowsOf(real.id);

    expect(
      await updateProcedure(userId, drenagem, {
        name: "LASER",
        professionalIds: [],
      }),
    ).toEqual(REPEATED);
    expect(
      await updateProfessional(userId, juliana, {
        name: "dra. camila",
        roleLabel: "",
        procedureIds: [drenagem],
      }),
    ).toEqual(REPEATED);
    expect(
      await updatePackage(userId, pack!.id, {
        name: nextPack!.name.toUpperCase(),
        procedureId: drenagem,
        sessionsTotal: 2,
        price: "10",
      }),
    ).toEqual(REPEATED);
    expect(await rowsOf(real.id)).toEqual(before);

    // Its own name, in another case, is not a repeated one.
    expect(
      await updateProcedure(userId, drenagem, { name: "DRENAGEM" }),
    ).toEqual(OK);
  });

  it("free the name of an inactive one, that then cannot come back", async () => {
    const drenagem = await procedureOf("Drenagem");
    const juliana = await professionalOf("Juliana");
    await setProcedureActive(userId, drenagem, false);
    await setProfessionalActive(userId, juliana, false);
    expect(await create.procedure("drenagem")).toMatchObject(OK);
    expect(
      await createProfessional(userId, {
        name: "juliana",
        roleLabel: "",
        procedureIds: [await procedureOf("Laser")],
      }),
    ).toMatchObject(OK);

    expect(await setProcedureActive(userId, drenagem, true)).toEqual(REPEATED);
    expect(await setProfessionalActive(userId, juliana, true)).toEqual(
      REPEATED,
    );
    // Still inactive, so it can be saved with the same name, or with another.
    expect(
      await updateProcedure(userId, drenagem, { name: "Drenagem" }),
    ).toEqual(OK);
    expect(
      await updateProcedure(userId, drenagem, { name: "Drenagem antiga" }),
    ).toEqual(OK);
    expect(await setProcedureActive(userId, drenagem, true)).toEqual(OK);
  });
});

describe("the catalog that the screens edit", () => {
  const readUsage = async (procedureId: string, professionalId: string) => {
    const catalog = await getEditableCatalog(userId, NOW);
    const usage = (item?: {
      futureAppointments: number;
      hasAppointments: boolean;
    }) => [item?.futureAppointments, item?.hasAppointments];
    return {
      procedure: usage(catalog.procedures.find(({ id }) => id === procedureId)),
      professional: usage(
        catalog.professionals.find(({ id }) => id === professionalId),
      ),
      pair: usage(
        catalog.pairs.find(
          (pair) =>
            pair.procedureId === procedureId &&
            pair.professionalId === professionalId,
        ),
      ),
    };
  };

  it("counts the future appointments, and knows of any other", async () => {
    await admin.appointment.deleteMany({ where: { storeId: real.id } });
    const { id, juliana } = await newProcedure();
    const drenagem = await procedureOf("Drenagem");
    const none = [0, false];
    expect(await readUsage(id, juliana)).toEqual({
      procedure: none,
      professional: none,
      pair: none,
    });

    const booked = await reserve(id, juliana);
    if (!booked.ok) throw new Error(booked.error);
    const { clientId } = await admin.appointment.findUniqueOrThrow({
      where: { id: booked.appointmentId },
    });
    // Another procedure of the same professional: one future, one past.
    await admin.appointment.createMany({
      data: ["2026-12-30", "2020-01-15"].map((date) => ({
        storeId: real.id,
        clientId,
        procedureId: drenagem,
        professionalId: juliana,
        startsAt: businessInstant(date, "10:00"),
        endsAt: businessInstant(date, "10:50"),
        source: "reception" as const,
      })),
    });
    expect(await readUsage(id, juliana)).toEqual({
      procedure: [1, true],
      professional: [2, true],
      pair: [1, true],
    });

    expect(
      await setStatus(userId, booked.appointmentId, "cancelled", NOW),
    ).toEqual(OK);
    expect(await readUsage(id, juliana)).toEqual({
      procedure: [0, true],
      professional: [1, true],
      pair: [0, true],
    });
  });

  it("has the inactive ones and their packages, only of the own store", async () => {
    const id = await procedureOf("Drenagem");
    const juliana = await professionalOf("Juliana");
    await setProcedureActive(userId, id, false);
    await setProfessionalActive(userId, juliana, false);

    const catalog = await getEditableCatalog(userId, NOW);

    const rows = await rowsOf(real.id);
    for (const key of ["procedures", "professionals", "packages"] as const) {
      expect(catalog[key].map((item) => item.id).sort()).toEqual(
        rows[key].map((item) => item.id).sort(),
      );
    }
    expect(catalog.pairs).toHaveLength(rows.pairs.length);
    const own = rows.packages.filter(({ procedureId }) => procedureId === id);
    expect(own).not.toEqual([]);
    expect(catalog.procedures.find((item) => item.id === id)).toMatchObject({
      active: false,
      packages: own.map(({ id, name }) => ({ id, name })),
    });
    expect(
      catalog.professionals.find((item) => item.id === juliana),
    ).toMatchObject({ active: false });
    expect(
      catalog.packages.find(({ procedureId }) => procedureId === id),
    ).toMatchObject({ procedureName: "Drenagem", procedureActive: false });
  });
});

describe("the address", () => {
  it("changes alone, and the optional parts can be empty", async () => {
    const before = await admin.store.findUnique({ where: { id: real.id } });

    expect(
      await updateAddress(userId, {
        addressLine: " Avenida Exemplo, 45 ",
        addressDistrict: " ",
        addressReference: "Ao lado da praça",
      }),
    ).toEqual(OK);

    const address = {
      addressLine: "Avenida Exemplo, 45",
      addressDistrict: null,
      addressReference: "Ao lado da praça",
    };
    expect(await getClinic(userId)).toMatchObject(address);
    // Also the version of the other settings stays.
    expect(await admin.store.findUnique({ where: { id: real.id } })).toEqual({
      ...before,
      ...address,
    });
  });

  it("needs the street", async () => {
    expect(
      await updateAddress(userId, {
        addressLine: " ",
        addressDistrict: "x".repeat(61),
        addressReference: "",
      }),
    ).toEqual(invalid("addressLine", "addressDistrict"));
  });
});

describe("a real store, straight in the database", () => {
  const asReal = <T>(fn: (tx: Tx) => Promise<T>) => withUserStore(userId, fn);
  const move = { storeId: other.id };

  it("changes and deletes only its own catalog without any filter", async () => {
    await admin.appointment.deleteMany({ where: { storeId: real.id } });
    const before = await rowsOf(other.id);

    await asReal(async (tx) => {
      const counts = [
        await tx.professional.updateMany({ data: { active: false } }),
        await tx.procedure.updateMany({ data: { active: false } }),
        await tx.procedureProfessional.updateMany({ data: { active: false } }),
        await tx.package.updateMany({ data: { name: "X" } }),
        await tx.package.deleteMany(),
        await tx.procedureProfessional.deleteMany(),
        await tx.procedure.deleteMany(),
        await tx.professional.deleteMany(),
      ];
      for (const { count } of counts) expect(count).toBeGreaterThan(0);
    });

    expect(await rowsOf(real.id)).toMatchObject({
      professionals: [],
      procedures: [],
      pairs: [],
      packages: [],
    });
    expect(await rowsOf(other.id)).toEqual(before);
  });

  it.each<[string, (tx: Tx) => Promise<unknown>]>([
    ["pair", (tx) => tx.procedureProfessional.deleteMany()],
    ["procedure", (tx) => tx.procedure.deleteMany()],
    ["professional", (tx) => tx.professional.deleteMany()],
  ])("cannot delete a %s in use", async (_name, remove) => {
    await expect(asReal(remove)).rejects.toMatchObject({ code: "P2003" });
  });

  it.each<[string, (tx: Tx) => Promise<unknown>]>([
    ["professional", (tx) => tx.professional.updateMany({ data: move })],
    ["procedure", (tx) => tx.procedure.updateMany({ data: move })],
    ["pair", (tx) => tx.procedureProfessional.updateMany({ data: move })],
    ["package", (tx) => tx.package.updateMany({ data: move })],
  ])("cannot move a %s to another store", async (_name, run) => {
    await expect(asReal(run)).rejects.toThrow(/permission denied/);
  });

  it("cannot point a package to a procedure of another store", async () => {
    const procedureId = await procedureOf("Drenagem", other);
    await expect(
      asReal((tx) => tx.package.updateMany({ data: { procedureId } })),
    ).rejects.toMatchObject({ code: "P2003" });
  });
});

describe("the demo reset", () => {
  it("restores what these functions changed", async () => {
    await setDemo(true);
    const catalog = async () => ({
      clinic: await getClinic(userId),
      professionals: (await listProfessionals(userId)).map(
        ({ name, roleLabel }) => [name, roleLabel],
      ),
      procedures: (await listProcedures(userId)).map((item) => [
        item.name,
        item.durationMin,
        item.priceCents,
        item.professionalIds.length,
      ]),
      packages: (await listPackages(userId)).map((item) => [
        item.name,
        item.sessionsTotal,
        item.priceCents,
      ]),
    });
    const before = await catalog();

    const { id } = await newProcedure();
    const drenagem = await procedureOf("Drenagem");
    await updateProcedure(userId, drenagem, {
      name: "Outro",
      durationMin: 10,
      professionalIds: [],
    });
    await setProcedureActive(userId, await procedureOf("Laser"), false);
    await createProfessional(userId, {
      name: "Bia",
      roleLabel: "X",
      procedureIds: [id],
    });
    await setProfessionalActive(userId, await professionalOf("Juliana"), false);
    await deletePackage(userId, (await listPackages(userId))[0]!.id);
    await updateAddress(userId, {
      addressLine: "Outra",
      addressDistrict: "Outro",
      addressReference: "Outra",
    });
    expect(await catalog()).not.toEqual(before);

    expect(await resetStore(userId, NOW)).toEqual(OK);

    expect(await catalog()).toEqual(before);
    expect((await rowsOf(real.id)).pairs.every(({ active }) => active)).toBe(
      true,
    );
  });
});
