import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  getClinic,
  listPackages,
  listProcedures,
  listProfessionals,
} from "@/server/clinic/catalog";
// eslint-disable-next-line no-restricted-imports -- closes the pool that withUserStore leaves open
import { getDb } from "@/server/db";
import { StoreAccessError, withUserStore, type Tx } from "@/server/with-store";
import { createLocalAdminClient } from "../../prisma/local-admin";

const newStore = (name: string) => ({
  id: randomUUID(),
  userId: randomUUID(),
  name,
  professional: randomUUID(),
  procedure: randomUUID(),
  package: randomUUID(),
  client: randomUUID(),
  appointment: randomUUID(),
  conversation: randomUUID(),
  message: randomUUID(),
});
const storeA = newStore("Clinic A");
const storeB = newStore("Clinic B");
const ids = [storeA.id, storeB.id];
const where = { storeId: { in: ids } };

let admin: PrismaClient;

async function clear() {
  await admin.message.deleteMany({ where });
  await admin.conversation.deleteMany({ where });
  await admin.appointment.deleteMany({ where });
  await admin.client.deleteMany({ where });
  await admin.package.deleteMany({ where });
  await admin.procedureProfessional.deleteMany({ where });
  await admin.procedure.deleteMany({ where });
  await admin.professional.deleteMany({ where });
}

/** 2030-01-15 in São Paulo, which is UTC-3. */
const at = (time: string) => new Date(`2030-01-15T${time}:00-03:00`);

const booking = (
  store: typeof storeA,
  change: Partial<Prisma.AppointmentUncheckedCreateInput> = {},
) => ({
  storeId: store.id,
  clientId: store.client,
  procedureId: store.procedure,
  professionalId: store.professional,
  startsAt: at("10:00"),
  endsAt: at("11:00"),
  source: "reception" as const,
  ...change,
});

beforeAll(async () => {
  admin = createLocalAdminClient();
  for (const { id, userId, name } of [storeA, storeB]) {
    await admin.store.create({
      // Only a demo store can delete everything. The tests of a normal store
      // are in demo.test.ts and clinic-edit.test.ts.
      data: { id, name, isDemo: true, members: { create: { userId } } },
    });
  }
});

beforeEach(async () => {
  await clear();
  for (const store of [storeA, storeB]) {
    const storeId = store.id;
    await admin.professional.create({
      data: {
        id: store.professional,
        storeId,
        name: "Ana Exemplo",
        roleLabel: "Esteticista",
      },
    });
    await admin.procedure.create({
      data: {
        id: store.procedure,
        storeId,
        name: "Limpeza de pele",
        durationMin: 60,
        priceCents: 18_000,
      },
    });
    await admin.procedureProfessional.create({
      data: {
        storeId,
        procedureId: store.procedure,
        professionalId: store.professional,
      },
    });
    await admin.package.create({
      data: {
        id: store.package,
        storeId,
        procedureId: store.procedure,
        name: "Pacote de exemplo",
        sessionsTotal: 10,
        priceCents: 150_000,
      },
    });
    await admin.client.create({
      data: {
        id: store.client,
        storeId,
        name: "Bia Exemplo",
        phone: "(11) 90000-0001",
      },
    });
    await admin.appointment.create({
      data: { id: store.appointment, ...booking(store) },
    });
    await admin.conversation.create({
      data: { id: store.conversation, storeId, clientId: store.client },
    });
    await admin.message.create({
      data: {
        id: store.message,
        storeId,
        conversationId: store.conversation,
        author: "client",
        body: "Oi",
      },
    });
  }
});

afterAll(async () => {
  await clear();
  await admin.storeMember.deleteMany({ where });
  await admin.store.deleteMany({ where: { id: { in: ids } } });
  await Promise.all([admin.$disconnect(), getDb().$disconnect()]);
});

const asA = <T>(fn: (tx: Tx) => Promise<T>) =>
  withUserStore(storeA.userId, (tx) => fn(tx));

/** Every row of the store B, to prove that nothing changed. */
const snapshotB = async () => {
  const own = { where: { storeId: storeB.id } };
  return [
    await admin.professional.findMany(own),
    await admin.procedure.findMany(own),
    await admin.procedureProfessional.findMany(own),
    await admin.package.findMany(own),
    await admin.client.findMany(own),
    await admin.appointment.findMany(own),
    await admin.conversation.findMany(own),
    await admin.message.findMany(own),
  ];
};

describe("isolation of the clinic tables", () => {
  // Without any filter: only row level security limits the result.
  const reads: [string, (tx: Tx) => Promise<{ storeId: string }[]>][] = [
    ["professional", (tx) => tx.professional.findMany()],
    ["procedure", (tx) => tx.procedure.findMany()],
    ["procedure_professional", (tx) => tx.procedureProfessional.findMany()],
    ["package", (tx) => tx.package.findMany()],
    ["client", (tx) => tx.client.findMany()],
    ["appointment", (tx) => tx.appointment.findMany()],
    ["conversation", (tx) => tx.conversation.findMany()],
    ["message", (tx) => tx.message.findMany()],
  ];

  it.each(reads)("reads only the own rows of %s", async (_table, read) => {
    const rows = await asA(read);

    expect(rows.map(({ storeId }) => storeId)).toEqual([storeA.id]);
  });

  it.each(reads)("reads no row of %s without a store", async (_t, read) => {
    expect(await getDb().$transaction((tx) => read(tx))).toEqual([]);
  });

  it("covers every table with a store", async () => {
    const tables = await admin.$queryRaw<{ name: string }[]>`
      SELECT table_name::text AS name FROM information_schema.columns
      WHERE table_schema = 'app' AND column_name = 'store_id'
        AND table_name NOT IN ('store_member', 'store_weekday')
    `;

    expect(tables.map(({ name }) => name).sort()).toEqual(
      reads.map(([table]) => table).sort(),
    );
  });

  it.each<[string, (tx: Tx) => Promise<{ count: number }>]>([
    [
      "procedure",
      (tx) => tx.procedure.updateMany({ data: { priceCents: 100 } }),
    ],
    [
      "professional",
      (tx) => tx.professional.updateMany({ data: { name: "Outro" } }),
    ],
    [
      "procedure_professional",
      (tx) => tx.procedureProfessional.updateMany({ data: { active: false } }),
    ],
    ["package", (tx) => tx.package.updateMany({ data: { priceCents: 100 } })],
    [
      "appointment",
      (tx) => tx.appointment.updateMany({ data: { status: "confirmed" } }),
    ],
    [
      "conversation",
      (tx) =>
        tx.conversation.updateMany({
          data: { state: "needs_reception", handoffReason: "health" },
        }),
    ],
  ])("updates only the own rows of %s", async (_table, update) => {
    const before = await snapshotB();

    expect(await asA(update)).toEqual({ count: 1 });
    expect(await snapshotB()).toEqual(before);
  });

  it.each<[string, (tx: Tx) => Promise<unknown>]>([
    [
      "client",
      (tx) =>
        tx.client.create({
          data: { storeId: storeB.id, name: "X", phone: "(11) 90000-0002" },
        }),
    ],
    [
      "appointment",
      (tx) =>
        tx.appointment.create({
          data: booking(storeB, {
            startsAt: at("14:00"),
            endsAt: at("15:00"),
          }),
        }),
    ],
    [
      "conversation",
      (tx) =>
        tx.conversation.create({
          data: { storeId: storeB.id, clientId: storeB.client },
        }),
    ],
    [
      "message",
      (tx) =>
        tx.message.create({
          data: {
            storeId: storeB.id,
            conversationId: storeB.conversation,
            author: "client",
            body: "Oi",
          },
        }),
    ],
    [
      "professional",
      (tx) =>
        tx.professional.create({
          data: { storeId: storeB.id, name: "X", roleLabel: "X" },
        }),
    ],
    [
      "procedure",
      (tx) =>
        tx.procedure.create({
          data: {
            storeId: storeB.id,
            name: "X",
            durationMin: 30,
            priceCents: 100,
          },
        }),
    ],
    [
      "package",
      (tx) =>
        tx.package.create({
          data: {
            storeId: storeB.id,
            procedureId: storeB.procedure,
            name: "X",
            sessionsTotal: 2,
            priceCents: 100,
          },
        }),
    ],
    [
      "pair of procedure and professional",
      (tx) =>
        tx.procedureProfessional.create({
          data: {
            storeId: storeB.id,
            procedureId: storeB.procedure,
            professionalId: storeB.professional,
          },
        }),
    ],
  ])("cannot create a %s in the other store", async (_table, create) => {
    const before = await snapshotB();

    await expect(asA(create)).rejects.toThrow(/row-level security/);
    expect(await snapshotB()).toEqual(before);
  });

  it.each<[string, string, (tx: Tx) => Promise<unknown>]>([
    [
      "an appointment",
      "client",
      (tx) =>
        tx.appointment.create({
          data: booking(storeA, {
            clientId: storeB.client,
            startsAt: at("14:00"),
            endsAt: at("15:00"),
          }),
        }),
    ],
    [
      "an appointment",
      "professional",
      // The same time as an appointment of store B: the error must not say it.
      (tx) =>
        tx.appointment.create({
          data: booking(storeA, { professionalId: storeB.professional }),
        }),
    ],
    [
      "a conversation",
      "client",
      (tx) =>
        tx.conversation.create({
          data: { storeId: storeA.id, clientId: storeB.client },
        }),
    ],
    [
      "a message",
      "conversation",
      (tx) =>
        tx.message.create({
          data: {
            storeId: storeA.id,
            conversationId: storeB.conversation,
            author: "agent",
            body: "Oi",
          },
        }),
    ],
    [
      "a package",
      "procedure",
      (tx) =>
        tx.package.create({
          data: {
            storeId: storeA.id,
            procedureId: storeB.procedure,
            name: "X",
            sessionsTotal: 2,
            priceCents: 100,
          },
        }),
    ],
    [
      "a procedure",
      "professional",
      (tx) =>
        tx.procedureProfessional.create({
          data: {
            storeId: storeA.id,
            procedureId: storeA.procedure,
            professionalId: storeB.professional,
          },
        }),
    ],
  ])("cannot link %s to a %s of the other store", async (_a, _b, create) => {
    await expect(asA(create)).rejects.toMatchObject({ code: "P2003" });
  });

  it("deletes only the own rows", async () => {
    const before = await snapshotB();

    // Without any filter, from the children to the parents.
    await asA(async (tx) => {
      expect(await tx.message.deleteMany()).toEqual({ count: 1 });
      expect(await tx.conversation.deleteMany()).toEqual({ count: 1 });
      expect(await tx.appointment.deleteMany()).toEqual({ count: 1 });
      expect(await tx.client.deleteMany()).toEqual({ count: 1 });
      expect(await tx.package.deleteMany()).toEqual({ count: 1 });
      expect(await tx.procedureProfessional.deleteMany()).toEqual({ count: 1 });
      expect(await tx.procedure.deleteMany()).toEqual({ count: 1 });
      expect(await tx.professional.deleteMany()).toEqual({ count: 1 });
    });

    expect(await snapshotB()).toEqual(before);
  });

  it("deletes nothing without a store", async () => {
    const before = await snapshotB();

    expect(await getDb().$transaction((tx) => tx.message.deleteMany())).toEqual(
      { count: 0 },
    );
    expect(await snapshotB()).toEqual(before);
  });

  it.each<[string, (tx: Tx) => Promise<unknown>]>([
    [
      "change a message",
      (tx) => tx.message.updateMany({ data: { body: "Outro" } }),
    ],
    [
      "move an appointment",
      (tx) => tx.appointment.updateMany({ data: { endsAt: at("12:00") } }),
    ],
    [
      "move a conversation to another client",
      (tx) => tx.conversation.updateMany({ data: { clientId: storeB.client } }),
    ],
    [
      "move an appointment to another client",
      (tx) => tx.appointment.updateMany({ data: { clientId: storeB.client } }),
    ],
    [
      "move an appointment to the past",
      (tx) => tx.appointment.updateMany({ data: { startsAt: at("08:00") } }),
    ],
    [
      "change the date of a message",
      (tx) => tx.message.updateMany({ data: { createdAt: at("08:00") } }),
    ],
    [
      "change a client",
      (tx) => tx.client.updateMany({ data: { name: "Outro" } }),
    ],
    ["delete the hours", (tx) => tx.storeWeekday.deleteMany()],
    ["delete a member", (tx) => tx.storeMember.deleteMany()],
    ["delete the store", (tx) => tx.store.deleteMany()],
    [
      "change the segment",
      (tx) => tx.store.updateMany({ data: { segment: "vet" } }),
    ],
  ])("cannot %s", async (_action, run) => {
    await expect(asA(run)).rejects.toThrow(/denied|negada/);
  });
});

describe("appointment constraints", () => {
  const book = (change: Partial<Prisma.AppointmentUncheckedCreateInput>) =>
    asA((tx) => tx.appointment.create({ data: booking(storeA, change) }));

  it.each([
    ["the same time", "10:00", "11:00"],
    ["the start", "09:30", "10:10"],
    ["the end", "10:50", "11:30"],
    ["the middle", "10:20", "10:40"],
    ["the whole time", "09:00", "12:00"],
  ])("refuses an overlap at %s", async (_case, from, to) => {
    await expect(book({ startsAt: at(from), endsAt: at(to) })).rejects.toThrow(
      "appointment_no_overlap",
    );
  });

  it("accepts one right before and one right after", async () => {
    await book({ startsAt: at("09:00"), endsAt: at("10:00") });
    await book({ startsAt: at("11:00"), endsAt: at("12:00") });

    expect(await asA((tx) => tx.appointment.count())).toBe(3);
  });

  it("refuses an overlap with a confirmed one", async () => {
    await asA((tx) =>
      tx.appointment.updateMany({ data: { status: "confirmed" } }),
    );

    await expect(book({})).rejects.toThrow("appointment_no_overlap");
  });

  it.each(["cancelled", "missed"] as const)(
    "frees the time of a %s one, which cannot come back over the new one",
    async (status) => {
      await asA((tx) => tx.appointment.updateMany({ data: { status } }));
      await book({});

      await expect(
        asA((tx) =>
          tx.appointment.update({
            where: { id: storeA.appointment },
            data: { status: "confirmed" },
          }),
        ),
      ).rejects.toThrow("appointment_no_overlap");
    },
  );

  it("accepts the same time with another professional", async () => {
    const professionalId = randomUUID();
    const storeId = storeA.id;
    await admin.professional.create({
      data: {
        id: professionalId,
        storeId,
        name: "Clara Exemplo",
        roleLabel: "Biomédica",
      },
    });
    await expect(book({ professionalId })).rejects.toMatchObject({
      // This professional does not do the procedure yet.
      code: "P2003",
    });

    await admin.procedureProfessional.create({
      data: { storeId, procedureId: storeA.procedure, professionalId },
    });
    await book({ professionalId });
  });

  it("lets only one of two simultaneous bookings win", async () => {
    const time = { startsAt: at("15:00"), endsAt: at("16:00") };
    const results = await Promise.allSettled([book(time), book(time)]);

    expect(results.map(({ status }) => status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
  });

  it("refuses one that crosses midnight in São Paulo", async () => {
    await expect(
      book({
        startsAt: at("23:30"),
        endsAt: new Date("2030-01-16T00:10:00-03:00"),
      }),
    ).rejects.toThrow("appointment_same_day");
  });

  it("accepts one until midnight, and one across midnight in UTC", async () => {
    await book({
      startsAt: at("23:00"),
      endsAt: new Date("2030-01-16T00:00:00-03:00"),
    });
    await book({ startsAt: at("20:30"), endsAt: at("21:30") });
  });

  it.each(["10:00", "09:00"])("refuses an end at %s", async (end) => {
    // Cancelled, so that the overlap check does not run before this one.
    await expect(
      book({ startsAt: at("10:00"), endsAt: at(end), status: "cancelled" }),
    ).rejects.toThrow("appointment_ends_after_start");
  });
});

describe("other constraints", () => {
  const procedure = (data: {
    name?: string;
    durationMin?: number;
    priceCents?: number;
  }) =>
    admin.procedure.create({
      data: {
        storeId: storeA.id,
        name: "Outro",
        durationMin: 30,
        priceCents: 100,
        ...data,
      },
    });

  it.each([5, 45, 480])("accepts a duration of %i", async (durationMin) => {
    await procedure({ durationMin });
  });

  it.each([0, 4, 42, 485])("refuses a duration of %i", async (durationMin) => {
    await expect(procedure({ durationMin })).rejects.toThrow(
      "procedure_duration_min_range",
    );
  });

  // Without the checks of the server: the same as its limits.
  const inserts = {
    professional: (data: object) =>
      admin.professional.create({
        data: { storeId: storeA.id, name: "Outro", roleLabel: "", ...data },
      }),
    procedure,
    package: (data: object) =>
      admin.package.create({
        data: {
          storeId: storeA.id,
          name: "Outro",
          procedureId: storeA.procedure,
          sessionsTotal: 2,
          priceCents: 100,
          ...data,
        },
      }),
  };

  it.each<[keyof typeof inserts, object]>([
    ["professional", { name: "é".repeat(60) }],
    ["procedure", { name: "é".repeat(60), priceCents: 100 }],
    ["procedure", { priceCents: 9_999_999 }],
    ["package", { name: "é".repeat(60), sessionsTotal: 2, priceCents: 100 }],
    ["package", { sessionsTotal: 50, priceCents: 9_999_999 }],
  ])("accepts a %s with %j", async (table, data) => {
    await inserts[table](data);
  });

  it.each<[keyof typeof inserts, object, string]>([
    ["professional", { name: "x".repeat(61) }, "professional_name_length"],
    ["professional", { name: "" }, "professional_name_length"],
    ["procedure", { name: "x".repeat(61) }, "procedure_name_length"],
    ["procedure", { priceCents: 99 }, "procedure_price_cents_range"],
    ["procedure", { priceCents: 10_000_000 }, "procedure_price_cents_range"],
    ["package", { name: "x".repeat(61) }, "package_name_length"],
    ["package", { sessionsTotal: 1 }, "package_sessions_total_range"],
    ["package", { sessionsTotal: 51 }, "package_sessions_total_range"],
    ["package", { priceCents: 99 }, "package_price_cents_range"],
    ["package", { priceCents: 10_000_000 }, "package_price_cents_range"],
  ])("refuses a %s with %j", async (table, data, constraint) => {
    await expect(inserts[table](data)).rejects.toThrow(constraint);
  });

  it("refuses a change out of the limits while the constraints are NOT VALID", async () => {
    const constraints = await admin.$queryRaw<{ convalidated: boolean }[]>`
      SELECT convalidated FROM pg_constraint
      WHERE connamespace = 'app'::regnamespace AND conname IN (
        'professional_name_length', 'procedure_name_length',
        'procedure_price_cents_range', 'package_name_length',
        'package_sessions_total_range', 'package_price_cents_range'
      )
    `;
    expect(constraints).toEqual(Array(6).fill({ convalidated: false }));
    await expect(
      asA((tx) => tx.procedure.updateMany({ data: { priceCents: 99 } })),
    ).rejects.toThrow("procedure_price_cents_range");
    await expect(
      asA((tx) => tx.package.updateMany({ data: { sessionsTotal: 51 } })),
    ).rejects.toThrow("package_sessions_total_range");
  });

  it.each([
    ["", false],
    ["é".repeat(2000), true],
    ["x".repeat(2001), false],
  ])("limits the text of a message (%#)", async (body, accepted) => {
    const result = asA((tx) =>
      tx.message.create({
        data: {
          storeId: storeA.id,
          conversationId: storeA.conversation,
          author: "client",
          body,
        },
      }),
    );

    if (accepted) await result;
    else await expect(result).rejects.toThrow("message_body_length");
  });
});

describe("clinic reads", () => {
  it("answers the clinic, with the defaults of an older store", async () => {
    expect(await getClinic(storeA.userId)).toEqual({
      name: storeA.name,
      segment: "estetica",
      addressLine: null,
      addressDistrict: null,
      addressReference: null,
      phone: null,
      slotStepMin: 30,
    });
  });

  it("answers the catalog of the own store", async () => {
    expect(await listProfessionals(storeA.userId)).toEqual([
      {
        id: storeA.professional,
        name: "Ana Exemplo",
        roleLabel: "Esteticista",
      },
    ]);
    expect(await listProcedures(storeA.userId)).toEqual([
      {
        id: storeA.procedure,
        name: "Limpeza de pele",
        durationMin: 60,
        priceCents: 18_000,
        professionalIds: [storeA.professional],
      },
    ]);
    expect(await listPackages(storeA.userId)).toEqual([
      {
        id: storeA.package,
        procedureId: storeA.procedure,
        name: "Pacote de exemplo",
        sessionsTotal: 10,
        priceCents: 150_000,
      },
    ]);
  });

  it("leaves out an inactive professional, also from the procedures", async () => {
    await admin.professional.update({
      where: { id: storeA.professional },
      data: { active: false },
    });

    expect(await listProfessionals(storeA.userId)).toEqual([]);
    expect(await listProcedures(storeA.userId)).toMatchObject([
      { id: storeA.procedure, professionalIds: [] },
    ]);
  });

  it("leaves out an inactive procedure and its packages", async () => {
    await admin.procedure.update({
      where: { id: storeA.procedure },
      data: { active: false },
    });

    expect(await listProcedures(storeA.userId)).toEqual([]);
    expect(await listPackages(storeA.userId)).toEqual([]);
  });

  it.each([getClinic, listProfessionals, listProcedures, listPackages])(
    "refuses a user without a store (%#)",
    async (read) => {
      await expect(read(randomUUID())).rejects.toBeInstanceOf(StoreAccessError);
    },
  );
});
