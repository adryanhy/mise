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
import type {
  AppointmentStatus,
  ConversationState,
  MessageAuthor,
  PrismaClient,
} from "@/generated/prisma/client";
import { businessInstant, toDbDate } from "@/lib/business-date";
import * as messagesModule from "@/server/agent/messages";
import { sendReminder } from "@/server/agent/reminder";
import { runAgent } from "@/server/agent/run";
// eslint-disable-next-line no-restricted-imports -- closes the pool that withUserStore leaves open
import { getDb } from "@/server/db";
import { resetStore } from "@/server/demo/reset";
import { createLocalAdminClient } from "../../prisma/local-admin";

const original = messagesModule.addMessage;
const store = { id: randomUUID(), userId: randomUUID() };
const other = { id: randomUUID(), userId: randomUUID() };
const ids = [store.id, other.id];
/** A Tuesday. */
const NOW = businessInstant("2026-12-22", "10:12");
const TRANSFER = "Vou chamar a recepção para te ajudar com isso.";
const HEALTH = "Essa dúvida é melhor com a nossa equipe. Já chamei a recepção.";
const BOOKED = "Agendado: Drenagem, terça-feira, 29/12, às 10:00, com Juliana.";
const OFFER =
  "Posso agendar Drenagem, terça-feira, 29/12, às 10:00, com Juliana?";

type Use = { name: string; input?: unknown };
type Body = {
  system: string;
  tools: { name: string }[];
  messages: { role: string; content: unknown }[];
};

let admin: PrismaClient;
const fetchMock = vi.fn<typeof fetch>();
const logged = vi.spyOn(console, "error");
let clientId: string;
let conversationId: string;
const idOf = new Map<string, string>();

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

const text = (value: string) => () =>
  Response.json({
    content: [{ type: "text", text: value }],
    stop_reason: "end_turn",
  });
const use =
  (...uses: Use[]) =>
  () =>
    Response.json({
      content: uses.map(({ name, input = {} }, index) => ({
        type: "tool_use",
        id: `t${index}`,
        name,
        input,
      })),
      stop_reason: "tool_use",
    });

/** What the model answers, one step for each call. */
function script(...steps: (() => Response | Promise<Response>)[]) {
  for (const step of steps)
    fetchMock.mockImplementationOnce(async () => step());
}
const bodies = () =>
  fetchMock.mock.calls.map(
    ([, init]) => JSON.parse(String(init?.body)) as Body,
  );
/** The results that the model got in its last call. */
function results(): { is_error: boolean; data: unknown }[] {
  const content = bodies().at(-1)!.messages.at(-1)!.content as {
    content: string;
    is_error: boolean;
  }[];
  return content.map(({ content, is_error }) => ({
    is_error,
    data: JSON.parse(content),
  }));
}

const send = (message: unknown, now = NOW) =>
  runAgent(store.userId, conversationId, message, now);
const conversation = () =>
  admin.conversation.findUniqueOrThrow({ where: { id: conversationId } });
const messages = async () =>
  (
    await admin.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: "asc" },
    })
  ).map(({ author, body }) => [author, body]);
const bookings = () => admin.appointment.findMany({ where: { clientId } });

async function say(author: MessageAuthor, body: string, minutesAgo = 5) {
  await admin.message.create({
    data: {
      storeId: store.id,
      conversationId,
      author,
      body,
      createdAt: new Date(NOW.getTime() - minutesAgo * 60_000),
    },
  });
}
const setState = (state: ConversationState) =>
  admin.conversation.update({ where: { id: conversationId }, data: { state } });

const drainage = (changes: object = {}) => ({
  name: "agendar",
  input: {
    procedimento_id: idOf.get("Drenagem"),
    profissional_id: idOf.get("Juliana"),
    inicio: "2026-12-29T10:00",
    ...changes,
  },
});

beforeAll(async () => {
  admin = createLocalAdminClient();
  vi.stubEnv("DEMO_MODE", "true");
  for (const { id, userId } of [store, other]) {
    await admin.store.create({
      data: {
        id,
        name: "Exemplo",
        isDemo: true,
        members: { create: { userId } },
      },
    });
    expect(await resetStore(userId, NOW)).toEqual({ ok: true });
  }
  const where = { storeId: store.id };
  for (const { id, name } of [
    ...(await admin.procedure.findMany({ where })),
    ...(await admin.professional.findMany({ where })),
  ]) {
    idOf.set(name, id);
  }
});

beforeEach(async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "example-key");
  vi.stubGlobal("fetch", fetchMock);
  logged.mockImplementation(() => {});
  const storeId = store.id;
  const client = await admin.client.create({
    data: { storeId, name: "Pessoa Fictícia", phone: "(11) 90000-0001" },
  });
  clientId = client.id;
  const created = await admin.conversation.create({
    data: { storeId, clientId },
  });
  conversationId = created.id;
});

afterEach(async () => {
  await admin.appointment.deleteMany({ where: { clientId } });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  logged.mockReset();
});

afterAll(async () => {
  await clear();
  await Promise.all([admin.$disconnect(), getDb().$disconnect()]);
});

describe("a simple answer", () => {
  it("saves both messages, in order, with the author set by the server", async () => {
    script(text("Olá! Como posso ajudar?"));

    expect(await send("  Oi  ")).toEqual({
      ok: true,
      reply: "Olá! Como posso ajudar?",
      actions: [],
      handedOff: false,
    });
    expect(await messages()).toEqual([
      ["client", "Oi"],
      ["agent", "Olá! Como posso ajudar?"],
    ]);
    expect(await conversation()).toMatchObject({
      state: "agent",
      agentBusySince: null,
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it("marks the conversation as busy while it answers", async () => {
    let busy: Date | null = null;
    script(async () => {
      busy = (await conversation()).agentBusySince;
      return text("Olá!")();
    });
    await send("Oi");
    expect(busy).toEqual(NOW);
  });

  it("never sends the name or the phone of the client", async () => {
    script(text("Olá!"));
    await send("Oi");
    const sent = String(fetchMock.mock.calls[0]![1]?.body);
    expect(sent).not.toContain("Pessoa Fictícia");
    expect(sent).not.toContain("90000-0001");
  });

  it("sends the last 20 messages, from one of the client", async () => {
    for (let index = 30; index > 0; index--) {
      await say(index % 2 ? "agent" : "client", `m${index}`, index * 45);
    }
    await say("system", "evento", 1);
    script(text("Olá!"));
    await send("Oi");

    const sent = bodies()[0]!.messages;
    // The oldest of the 20 is from the agent, and the API refuses it first.
    expect(sent).toHaveLength(19);
    expect(sent[0]).toEqual({ role: "user", content: "m18" });
    expect(sent.at(-1)).toEqual({ role: "user", content: "Oi" });
    expect(JSON.stringify(sent)).not.toContain("evento");
  });
});

describe("tools", () => {
  it("info_clinica gives the address and the hours", async () => {
    script(use({ name: "info_clinica" }), text("Certo."));
    expect(await send("Onde fica?")).toMatchObject({
      actions: [{ tool: "info_clinica", ok: true }],
    });
    expect(results()[0]!.data).toMatchObject({
      endereco: "Rua Exemplo, 123",
      telefone: "(11) 90000-0000",
      horarios: [
        { dia: "domingo", horario: "fechado" },
        { dia: "segunda-feira", horario: "09:00 às 19:00" },
        ...Array.from({ length: 4 }, () => expect.anything()),
        { dia: "sábado", horario: "09:00 às 13:00" },
      ],
    });
  });

  it("procedimentos gives prices, packages and professionals", async () => {
    script(use({ name: "procedimentos" }), text("Certo."));
    await send("Quanto custa?");
    expect(results()[0]!.data).toContainEqual({
      procedimento_id: idOf.get("Drenagem"),
      nome: "Drenagem",
      duracao_min: 50,
      preco: "R$ 150,00",
      profissionais: [
        {
          profissional_id: idOf.get("Juliana"),
          nome: "Juliana",
          funcao: "Esteticista",
        },
      ],
      pacotes: [
        { nome: "Pacote de drenagem", sessoes: 10, preco: "R$ 1.350,00" },
      ],
    });
  });

  it("horarios_livres shows the same time for each professional", async () => {
    const input = {
      procedimento_id: idOf.get("Limpeza de pele"),
      data: "2026-12-29",
      profissional_id: null,
    };
    script(use({ name: "horarios_livres", input }), text("Certo."));
    await send("Tem limpeza dia 29?");
    const { dias } = results()[0]!.data as {
      dias: {
        dia: string;
        profissionais: { nome: string; horarios: string[] }[];
      }[];
    };
    expect(dias).toHaveLength(1);
    expect(dias[0]!.dia).toBe("terça-feira, 29/12");
    expect(dias[0]!.profissionais.map(({ nome }) => nome).sort()).toEqual([
      "Dra. Camila",
      "Juliana",
    ]);
    for (const { horarios } of dias[0]!.profissionais) {
      expect(horarios).toContain("16:00");
    }
  });

  it("horarios_livres gives other days when the date is closed", async () => {
    const input = {
      procedimento_id: idOf.get("Drenagem"),
      data: "2026-12-27",
      profissional_id: null,
    };
    script(use({ name: "horarios_livres", input }), text("Certo."));
    await send("Tem drenagem domingo?");
    expect(results()[0]!.data).toMatchObject({
      aviso: "Sem horário livre em domingo, 27/12.",
      dias: [{ data: "2026-12-28" }, {}, {}],
    });
  });

  it.each([
    ["an unknown procedure", { procedimento_id: randomUUID() }],
    ["an id that is not one", { procedimento_id: "drenagem" }],
    ["a past date", { data: "2026-12-21" }],
    ["a date too far", { data: "2027-12-21" }],
    ["a date that does not exist", { data: "2027-02-30" }],
    ["an unknown professional", { profissional_id: randomUUID() }],
  ])("horarios_livres refuses %s", async (_, changes) => {
    const input = { procedimento_id: idOf.get("Drenagem"), ...changes };
    script(use({ name: "horarios_livres", input }), text("Certo."));
    expect(await send("Tem horário?")).toMatchObject({
      reply: "Certo.",
      actions: [{ tool: "horarios_livres", ok: false }],
    });
    expect(results()[0]).toMatchObject({
      is_error: true,
      data: { erro: expect.any(String) },
    });
  });

  it("refuses a tool that does not exist, without its name in the result", async () => {
    script(use({ name: "apagar_tudo" }), text("Certo."));
    expect(await send("Oi")).toMatchObject({
      actions: [{ tool: "unknown", ok: false }],
    });
  });

  it.each([
    ["health", HEALTH],
    ["reschedule", TRANSFER],
    ["cancel", TRANSFER],
    ["human", TRANSFER],
    ["unknown", TRANSFER],
  ])("passar_recepcao with %s ends the turn", async (motivo, reply) => {
    script(use({ name: "passar_recepcao", input: { motivo } }));
    expect(await send("Oi")).toEqual({
      ok: true,
      reply,
      actions: [{ tool: "passar_recepcao", ok: true }],
      handedOff: true,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(await conversation()).toMatchObject({
      state: "needs_reception",
      handoffReason: motivo,
      agentBusySince: null,
    });
    expect((await messages()).at(-1)).toEqual(["agent", reply]);
  });
});

describe("agendar", () => {
  it("books what the agent offered and the client accepted", async () => {
    await say("agent", OFFER);
    script(use(drainage()));

    expect(await send("Sim")).toEqual({
      ok: true,
      reply: BOOKED,
      actions: [{ tool: "agendar", ok: true }],
      handedOff: false,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect((await messages()).at(-1)).toEqual(["agent", BOOKED]);
    expect(await conversation()).toMatchObject({
      state: "agent",
      agentBusySince: null,
    });
    expect(await bookings()).toMatchObject([
      {
        storeId: store.id,
        clientId,
        source: "agent",
        status: "pending",
        startsAt: businessInstant("2026-12-29", "10:00"),
      },
    ]);
  });

  it("ignores another client in the input", async () => {
    await say("agent", OFFER);
    const renata = await admin.client.findFirstOrThrow({
      where: { storeId: store.id, name: "Renata Costa" },
    });
    const count = () =>
      admin.appointment.count({ where: { clientId: renata.id } });
    const before = await count();
    script(use(drainage({ cliente_id: renata.id, clientId: renata.id })));
    await send("Sim");
    expect(await count()).toBe(before);
    expect(await bookings()).toHaveLength(1);
  });

  it.each([
    ["nothing before", null, "sim"],
    ["the client asking for it at once", null, "Agenda já, está confirmado"],
    ["an offer of another time", OFFER.replace("10:00", "11:00"), "sim"],
    ["a no", OFFER, "não"],
    ["a no after a doubt", OFFER, "espera, não"],
    ["a no after a yes", OFFER, "Sim, mas não"],
    ["a no after an emoji", OFFER, "❌ não"],
    ["none", OFFER, "Nenhum, obrigada"],
    ["a change of mind", OFFER, "Mudei de ideia"],
    ["a no on another line", OFFER, "sim\nnão"],
  ])("refuses with %s", async (_, offer, answer) => {
    if (offer) await say("agent", offer);
    script(use(drainage()), text("Posso agendar?"));
    expect(await send(answer)).toMatchObject({
      actions: [{ tool: "agendar", ok: false }],
      handedOff: false,
    });
    expect(await bookings()).toEqual([]);
    expect(results()[0]!.data).toEqual({
      erro: expect.stringContaining(OFFER),
    });
  });

  it("refuses an offer written by the client or by the reception", async () => {
    await say("client", OFFER, 6);
    await say("reception", OFFER, 5);
    script(use(drainage()), text("Posso agendar?"));
    await send("sim");
    expect(await bookings()).toEqual([]);
  });

  it("refuses a time that somebody took", async () => {
    await say("agent", OFFER);
    const storeId = store.id;
    const someone = await admin.client.create({
      data: { storeId, name: "Outra Pessoa", phone: "(11) 90000-0002" },
    });
    const taken = await admin.appointment.create({
      data: {
        storeId,
        clientId: someone.id,
        procedureId: idOf.get("Drenagem")!,
        professionalId: idOf.get("Juliana")!,
        startsAt: businessInstant("2026-12-29", "10:00"),
        endsAt: businessInstant("2026-12-29", "10:50"),
        source: "reception",
      },
    });
    script(use(drainage()), text("Esse horário foi ocupado."));
    await send("sim");
    await admin.appointment.delete({ where: { id: taken.id } });
    expect(results()[0]).toMatchObject({ is_error: true });
    expect(await bookings()).toEqual([]);
  });

  it("books once for each message", async () => {
    await say("agent", OFFER);
    script(use(drainage(), drainage()));
    expect(await send("sim")).toMatchObject({ actions: [{ ok: true }] });
    expect(await bookings()).toHaveLength(1);
  });

  it("books and calls the reception in the same answer", async () => {
    await say("agent", OFFER);
    // The handoff comes last, and still goes together with the booking.
    script(
      use(drainage(), {
        name: "passar_recepcao",
        input: { motivo: "health" },
      }),
    );
    expect(await send("sim")).toMatchObject({
      reply: `${BOOKED} ${HEALTH}`,
      handedOff: true,
    });
    expect(await bookings()).toHaveLength(1);
    expect(await conversation()).toMatchObject({
      state: "needs_reception",
      handoffReason: "health",
      agentBusySince: null,
    });
  });

  it("does not book when the answer cannot be saved", async () => {
    await say("agent", OFFER);
    const spy = vi
      .spyOn(messagesModule, "addMessage")
      .mockImplementation(async (...args) => {
        if (args[1].author === "agent") throw new Error("no");
        return original(...args);
      });
    script(use(drainage()));
    await expect(send("sim")).rejects.toThrow("no");
    spy.mockRestore();
    expect(await bookings()).toEqual([]);
  });

  it("does not book after the reception took the conversation", async () => {
    await say("agent", OFFER);
    script(async () => {
      await setState("with_reception");
      return use(drainage())();
    });
    expect(await send("sim")).toMatchObject({ reply: "", handedOff: true });
    expect(await bookings()).toEqual([]);
  });
});

describe("an answer that says it is booked", () => {
  const AGAIN = `Ainda não agendei. ${OFFER}`;

  async function booked(time: string) {
    const startsAt = businessInstant("2026-12-29", time);
    await admin.appointment.create({
      data: {
        storeId: store.id,
        clientId,
        procedureId: idOf.get("Drenagem")!,
        professionalId: idOf.get("Juliana")!,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 50 * 60_000),
        source: "reception",
      },
    });
  }

  it.each(["Agendado! Até lá.", "Certo.", "Seu horário foi cancelado."])(
    "books what the client accepted when the model only writes %j",
    async (reply) => {
      await say("agent", OFFER);
      script(text(reply));
      expect(await send("sim")).toEqual({
        ok: true,
        reply: BOOKED,
        actions: [{ tool: "agendar", ok: true }],
        handedOff: false,
      });
      expect(await bookings()).toHaveLength(1);
    },
  );

  it("does not book when the model calls the reception", async () => {
    await say("agent", OFFER);
    script(use({ name: "passar_recepcao", input: { motivo: "human" } }));
    expect(await send("sim")).toMatchObject({ reply: TRANSFER });
    expect(await bookings()).toEqual([]);
  });

  it("asks again once, and then calls the reception", async () => {
    await say("agent", OFFER);
    script(text("Está agendado!"), text("Marquei para você."));
    expect(await send("acho que sim")).toMatchObject({
      reply: AGAIN,
      handedOff: false,
    });
    const later = new Date(NOW.getTime() + 60_000);
    expect(await send("acho", later)).toMatchObject({
      reply: TRANSFER,
      handedOff: true,
    });
    expect(await bookings()).toEqual([]);
    expect(logged.mock.calls).toEqual([["Agent failed: false_claim"]]);
  });

  it("books after the second question", async () => {
    await say("agent", AGAIN);
    script(text("Agendado!"));
    expect(await send("sim")).toMatchObject({ reply: BOOKED });
    expect(await bookings()).toHaveLength(1);
  });

  it.each([
    "Agendado para 29/12 às 10:00!",
    "Seu horário foi cancelado.",
    "Prontinho, reservei.",
  ])("never sends %j without anything in the schedule", async (reply) => {
    script(text(reply));
    expect(await send("Oi")).toMatchObject({
      reply: TRANSFER,
      handedOff: true,
    });
  });

  it("keeps what is true, and corrects another time", async () => {
    await booked("14:00");
    const reply = "Você está agendada em 29/12 às 14:00.";
    script(text(reply), text(reply.replace("14:00", "15:00")));
    expect(await send("Que horas é o meu?")).toMatchObject({ reply });
    expect(
      await send("Certeza?", new Date(NOW.getTime() + 60_000)),
    ).toMatchObject({
      reply:
        "O que está na agenda para você: Drenagem, terça-feira, 29/12, às 14:00, com Juliana.",
      handedOff: false,
    });
  });

  it("does not say it is booked after the time was taken", async () => {
    await say("agent", OFFER);
    const storeId = store.id;
    const someone = await admin.client.create({
      data: { storeId, name: "Outra Pessoa", phone: "(11) 90000-0002" },
    });
    const taken = await admin.appointment.create({
      data: {
        storeId,
        clientId: someone.id,
        procedureId: idOf.get("Drenagem")!,
        professionalId: idOf.get("Juliana")!,
        startsAt: businessInstant("2026-12-29", "10:00"),
        endsAt: businessInstant("2026-12-29", "10:50"),
        source: "reception",
      },
    });
    script(text("Agendado!"));
    const result = await send("sim");
    await admin.appointment.delete({ where: { id: taken.id } });
    expect(result).toMatchObject({
      reply: TRANSFER,
      actions: [{ tool: "agendar", ok: false }, { ok: true }],
    });
    expect(await bookings()).toEqual([]);
  });
});

describe("the limit of the day", () => {
  const used = () => admin.store.findUniqueOrThrow({ where: { id: store.id } });
  const setUsed = (agentAnswers: number, day = "2026-12-22") =>
    admin.store.update({
      where: { id: store.id },
      data: { agentAnswers, agentDay: toDbDate(day) },
    });
  afterEach(() => setUsed(0));

  it("calls the reception after it, without a call to the AI", async () => {
    vi.stubEnv("AGENT_DAILY_LIMIT", "2");
    await setUsed(1);
    const { updatedAt } = await used();
    script(text("Olá!"));
    expect(await send("Oi")).toMatchObject({ reply: "Olá!" });
    expect(await used()).toMatchObject({ agentAnswers: 2, updatedAt });

    expect(await send("Oi", new Date(NOW.getTime() + 60_000))).toEqual({
      ok: true,
      reply: TRANSFER,
      actions: [{ tool: "passar_recepcao", ok: true }],
      handedOff: true,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect((await used()).agentAnswers).toBe(2);
    expect(logged.mock.calls).toEqual([["Agent failed: daily_limit"]]);
  });

  it("is 200 without the variable", async () => {
    await setUsed(200);
    expect(await send("Oi")).toMatchObject({ handedOff: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("starts again on another day", async () => {
    await setUsed(200, "2026-12-21");
    script(text("Olá!"));
    expect(await send("Oi")).toMatchObject({ reply: "Olá!" });
    expect(await used()).toMatchObject({
      agentAnswers: 1,
      agentDay: toDbDate("2026-12-22"),
    });
  });

  it("does not count a message for the reception", async () => {
    await setState("with_reception");
    await setUsed(5);
    await send("Oi");
    expect((await used()).agentAnswers).toBe(5);
  });
});

describe("reminder", () => {
  const CONFIRM = OFFER.replace("agendar", "confirmar");
  const REMINDER = `Olá! Passando para lembrar do seu horário. ${CONFIRM}`;
  const CONFIRMED = BOOKED.replace("Agendado", "Confirmado");
  const OK = { ok: true };
  const NOT_PENDING = { ok: false, error: "NOT_PENDING" };
  const NOT_FOUND = { ok: false, error: "NOT_FOUND" };
  const BEFORE = new Date(NOW.getTime() - 60_000);

  async function appointment(
    time = "10:00",
    status: AppointmentStatus = "pending",
  ) {
    const startsAt = businessInstant("2026-12-29", time);
    const { id } = await admin.appointment.create({
      data: {
        storeId: store.id,
        clientId,
        procedureId: idOf.get("Drenagem")!,
        professionalId: idOf.get("Juliana")!,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 50 * 60_000),
        source: "reception",
        status,
      },
    });
    return id;
  }
  const remind = (id: string, now = BEFORE) =>
    sendReminder(store.userId, id, now);
  async function reminded(time?: string) {
    const id = await appointment(time);
    expect(await remind(id)).toEqual(OK);
    return id;
  }
  const statusOf = async (id: string) =>
    (await admin.appointment.findUniqueOrThrow({ where: { id } })).status;
  const answer = (status: string, extra: object = {}) => ({
    name: "responder_confirmacao",
    input: { status, ...extra },
  });

  describe("sendReminder", () => {
    it("asks the client in the last conversation", async () => {
      const id = await reminded();
      expect(await messages()).toEqual([["agent", REMINDER]]);
      expect(await conversation()).toMatchObject({
        state: "agent",
        lastMessageAt: BEFORE,
      });
      expect(await bookings()).toMatchObject([
        { id, status: "pending", reminderSentAt: BEFORE },
      ]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("creates a conversation when there is none", async () => {
      await admin.conversation.delete({ where: { id: conversationId } });
      await reminded();
      const all = await admin.conversation.findMany({
        where: { clientId },
        include: { messages: true },
      });
      expect(all).toMatchObject([
        { state: "agent", messages: [{ author: "agent", body: REMINDER }] },
      ]);
    });

    it("does not write twice, not even with two calls at once", async () => {
      const id = await appointment();
      expect(await Promise.all([remind(id), remind(id)])).toEqual([OK, OK]);
      expect(await remind(id, NOW)).toEqual(OK);
      expect(await messages()).toHaveLength(1);
    });

    it.each(["confirmed", "cancelled", "missed"] as const)(
      "refuses a %s appointment",
      async (status) => {
        expect(await remind(await appointment("10:00", status))).toEqual(
          NOT_PENDING,
        );
        expect(await messages()).toEqual([]);
      },
    );

    it("refuses an appointment that has started", async () => {
      const id = await appointment();
      const start = businessInstant("2026-12-29", "10:00");
      expect(await remind(id, start)).toEqual(NOT_PENDING);
      expect(await messages()).toEqual([]);
    });

    it("does not find an appointment of another store", async () => {
      const id = await appointment();
      expect(await sendReminder(other.userId, id, NOW)).toEqual(NOT_FOUND);
      expect(await remind(randomUUID())).toEqual(NOT_FOUND);
      expect(await remind("x")).toEqual(NOT_FOUND);
      expect(await messages()).toEqual([]);
    });
  });

  it("confirms", async () => {
    const id = await reminded();
    script(use(answer("confirmed")));
    expect(await send("Confirmo")).toEqual({
      ok: true,
      reply: CONFIRMED,
      actions: [{ tool: "responder_confirmacao", ok: true }],
      handedOff: false,
    });
    expect(await statusOf(id)).toBe("confirmed");
    expect(await conversation()).toMatchObject({ state: "agent" });
    expect(bodies()[0]!.system).toContain(CONFIRM);
  });

  describe("the message right after a booking", () => {
    const CONFIRMATION =
      'Oi! Reservei seu horário: Drenagem com Juliana, terça-feira, 29/12 às 10:00. Para confirmar, é só responder "sim".';
    const confirm = (id: string) =>
      sendReminder(store.userId, id, BEFORE, "confirmation");

    it("has its own text, and only the first of the two is sent", async () => {
      const id = await appointment();
      expect(await confirm(id)).toEqual(OK);
      expect(await remind(id, NOW)).toEqual(OK);
      expect(await messages()).toEqual([["agent", CONFIRMATION]]);
      expect(await bookings()).toMatchObject([
        { id, status: "pending", reminderSentAt: BEFORE },
      ]);
    });

    it("does not follow a reminder", async () => {
      const id = await reminded();
      expect(await confirm(id)).toEqual(OK);
      expect(await messages()).toEqual([["agent", REMINDER]]);
    });

    it.each([
      ["sim", "confirmed"],
      ["não vou poder ir", "cancelled"],
    ])("takes the answer %j", async (message, status) => {
      const id = await appointment();
      await confirm(id);
      script(use(answer(status)));
      expect(await send(message)).toMatchObject({
        actions: [{ tool: "responder_confirmacao", ok: true }],
      });
      expect(await statusOf(id)).toBe(status);
    });
  });

  it("cancels and calls the reception to offer another time", async () => {
    const id = await reminded();
    script(use(answer("cancelled")));
    expect(await send("Não vou poder ir")).toEqual({
      ok: true,
      reply: `Cancelado: Drenagem, terça-feira, 29/12, às 10:00, com Juliana. ${TRANSFER}`,
      actions: [{ tool: "responder_confirmacao", ok: true }],
      handedOff: true,
    });
    expect(await statusOf(id)).toBe("cancelled");
    expect(await conversation()).toMatchObject({
      state: "needs_reception",
      handoffReason: "reschedule",
    });
  });

  it.each([
    ["confirmed", "acho que sim"],
    ["confirmed", "não"],
    ["cancelled", "não"],
    ["cancelled", "não vou cancelar"],
    ["missed", "não"],
  ])("does not set %s after %j", async (status, message) => {
    const id = await reminded();
    script(use(answer(status)), text(CONFIRM));
    expect(await send(message)).toMatchObject({
      reply: CONFIRM,
      actions: [{ tool: "responder_confirmacao", ok: false }],
      handedOff: false,
    });
    expect(await statusOf(id)).toBe("pending");
  });

  it("asks again and then accepts the answer", async () => {
    const id = await reminded();
    script(text(CONFIRM), use(answer("confirmed")));
    await send("Talvez");
    expect(await statusOf(id)).toBe("pending");
    await send("sim", new Date(NOW.getTime() + 60_000));
    expect(await statusOf(id)).toBe("confirmed");
  });

  it("changes only the last of two reminders, whatever the input", async () => {
    const first = await appointment("10:00");
    const second = await appointment("11:00");
    expect(await remind(second, new Date(BEFORE.getTime() - 60_000))).toEqual(
      OK,
    );
    expect(await remind(first)).toEqual(OK);
    script(use(answer("confirmed", { appointmentId: second, id: second })));
    await send("sim");
    expect(await statusOf(first)).toBe("confirmed");
    expect(await statusOf(second)).toBe("pending");

    // The older one does not come back.
    script(use(answer("confirmed")), text("Certo."));
    expect(await send("sim", new Date(NOW.getTime() + 60_000))).toMatchObject({
      actions: [{ ok: false }],
    });
    expect(await statusOf(second)).toBe("pending");
  });

  it.each(["cancelled", "confirmed", "missed"] as const)(
    "has no tool when the appointment is already %s",
    async (status) => {
      const id = await reminded();
      await admin.appointment.update({ where: { id }, data: { status } });
      script(use(answer("confirmed")), text("Certo."));
      expect(await send("sim")).toMatchObject({ actions: [{ ok: false }] });
      const [{ system, tools }] = bodies() as [Body];
      expect(tools.map(({ name }) => name)).not.toContain(
        "responder_confirmacao",
      );
      expect(system).not.toContain("Lembrete enviado");
      expect(await statusOf(id)).toBe(status);
    },
  );

  it("has no tool for an appointment without a reminder", async () => {
    const id = await appointment();
    await say("agent", CONFIRM);
    script(use(answer("confirmed")), text("Certo."));
    expect(await send("sim")).toMatchObject({ actions: [{ ok: false }] });
    expect(await statusOf(id)).toBe("pending");
  });

  it("keeps what the reception changed while the agent was thinking", async () => {
    const id = await reminded();
    script(async () => {
      await admin.appointment.update({
        where: { id },
        data: { status: "cancelled" },
      });
      return use(answer("confirmed"))();
    }, text("Certo."));
    expect(await send("sim")).toMatchObject({
      reply: TRANSFER,
      handedOff: true,
    });
    expect(await statusOf(id)).toBe("cancelled");
  });

  it("does nothing after the reception took the conversation", async () => {
    const id = await reminded();
    await setState("with_reception");
    expect(await send("sim")).toMatchObject({ reply: "", handedOff: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await statusOf(id)).toBe("pending");
  });

  it("does nothing when the reception takes it in the middle", async () => {
    const id = await reminded();
    script(async () => {
      await setState("with_reception");
      return use(answer("confirmed"))();
    }, text("Confirmado!"));
    expect(await send("sim")).toMatchObject({ reply: "", handedOff: true });
    expect(await statusOf(id)).toBe("pending");
  });

  it.each([
    ["sim", "confirmed", "Confirmado"],
    ["não vou poder ir", "cancelled", "Cancelado"],
  ])(
    "saves the clear answer %j when the model forgets the tool",
    async (message, status, word) => {
      const id = await reminded();
      script(text("Sua Drenagem está confirmada!"));
      const result = await send(message);
      expect(result).toMatchObject({
        reply: expect.stringMatching(
          new RegExp(
            `^${word}: Drenagem, terça-feira, 29/12, às 10:00, com Juliana\\.`,
          ),
        ),
        actions: [{ tool: "responder_confirmacao", ok: true }],
        handedOff: status === "cancelled",
      });
      expect(await statusOf(id)).toBe(status);
    },
  );

  it.each([
    ["cancelled", "sim", "confirmed"],
    ["confirmed", "não vou", "cancelled"],
    ["missed", "não vou", "cancelled"],
  ])(
    "follows the client when the model says %s after %j",
    async (wrong, message, status) => {
      const id = await reminded();
      script(use(answer(wrong)), text("Certo."));
      expect(await send(message)).toMatchObject({
        actions: [{ ok: false }, { ok: true }],
      });
      expect(await statusOf(id)).toBe(status);
    },
  );

  it("cancels when the model only calls the reception", async () => {
    const id = await reminded();
    script(use({ name: "passar_recepcao", input: { motivo: "reschedule" } }));
    expect(await send("não vou")).toMatchObject({
      reply: expect.stringMatching(/^Cancelado: Drenagem/),
      handedOff: true,
    });
    expect(await statusOf(id)).toBe("cancelled");
  });

  it("never says that it is confirmed when it is not", async () => {
    const id = await reminded();
    script(text("Que bom! Sua Drenagem está confirmada."));
    expect(await send("acho que sim")).toMatchObject({
      reply: CONFIRM,
      actions: [],
    });
    expect(await statusOf(id)).toBe("pending");
  });

  it("makes one change for each message", async () => {
    const id = await reminded();
    script(use(answer("confirmed"), answer("cancelled")));
    expect(await send("sim")).toMatchObject({
      actions: [{ ok: true }],
      handedOff: false,
    });
    expect(await statusOf(id)).toBe("confirmed");
  });

  it("can ask about a professional who left the catalog", async () => {
    await reminded();
    const where = { id: idOf.get("Juliana")! };
    await admin.professional.update({ where, data: { active: false } });
    script(text(CONFIRM));
    try {
      expect(await send("Talvez")).toMatchObject({ reply: CONFIRM });
    } finally {
      await admin.professional.update({ where, data: { active: true } });
    }
  });
});

describe("names in the answer", () => {
  it("takes away a surname that the catalog does not have", async () => {
    script(text(OFFER.replace("Juliana", "Juliana Silva")));
    expect(await send("Dia 29 às 10h")).toMatchObject({ reply: OFFER });
    expect((await messages()).at(-1)).toEqual(["agent", OFFER]);
  });

  it.each([
    "Vou falar com a Equipe para você.",
    "Um momento, com a Recepção.",
    "Você pode tirar isso com a Clínica.",
    "Fale com a Recepção, com a Equipe ou com a Clínica das 9:00 às 19:00.",
  ])("does not take %j for a person", async (reply) => {
    script(text(reply));
    expect(await send("Oi")).toMatchObject({ reply, handedOff: false });
  });

  it("calls the reception for a professional who does not exist", async () => {
    script(text("Tenho 10:00 com a Dra. Fernanda."));
    expect(await send("Tem horário?")).toMatchObject({
      reply: TRANSFER,
      handedOff: true,
    });
    expect(logged.mock.calls).toEqual([["Agent failed: unknown_name"]]);
  });
});

describe("failures", () => {
  const SECRET = "meu segredo de saude";

  it.each([
    [
      "http_400_invalid_request_error",
      () =>
        Response.json(
          { error: { type: "invalid_request_error", message: SECRET } },
          { status: 400 },
        ),
    ],
    [
      "http_402_billing_error",
      () =>
        Response.json({ error: { type: "billing_error" } }, { status: 402 }),
    ],
    ["http_500_unknown", () => new Response(SECRET, { status: 500 })],
    [
      "TimeoutError",
      () => Promise.reject(new DOMException(SECRET, "TimeoutError")),
    ],
    ["TypeError", () => Promise.reject(new TypeError(SECRET))],
    ["invalid_answer", text("a".repeat(2001))],
  ])("transfers with %s and logs no content", async (code, step) => {
    script(step);
    expect(await send(SECRET)).toEqual({
      ok: true,
      reply: TRANSFER,
      actions: [{ tool: "passar_recepcao", ok: true }],
      handedOff: true,
    });
    expect(await conversation()).toMatchObject({
      state: "needs_reception",
      handoffReason: "unknown",
      agentBusySince: null,
    });
    expect(logged.mock.calls).toEqual([[`Agent failed: ${code}`]]);
  });

  it("transfers without a key and without a call", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await send("Oi")).toMatchObject({ handedOff: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged.mock.calls).toEqual([["Agent failed: missing_key"]]);
  });

  it("stops after 5 calls to the model", async () => {
    fetchMock.mockImplementation(async () => use({ name: "info_clinica" })());
    expect(await send("Oi")).toMatchObject({
      reply: TRANSFER,
      handedOff: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(logged.mock.calls).toEqual([["Agent failed: too_many_rounds"]]);
  });

  it("uses one limit of 20 seconds for all the calls", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    script(use({ name: "info_clinica" }), text("Certo."));
    await send("Oi");
    expect(timeout.mock.calls).toEqual([[20_000]]);
    const signals = fetchMock.mock.calls.map(([, init]) => init?.signal);
    expect(signals).toHaveLength(2);
    expect(signals[0]).toBe(signals[1]);
    timeout.mockRestore();
  });
});

describe("who answers", () => {
  it.each(["with_reception", "needs_reception"] as const)(
    "only saves the message with %s",
    async (state) => {
      await setState(state);
      expect(await send("Oi")).toEqual({
        ok: true,
        reply: "",
        actions: [],
        handedOff: true,
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await messages()).toEqual([["client", "Oi"]]);
      expect(await conversation()).toMatchObject({
        state,
        agentBusySince: null,
      });
    },
  );

  it("drops the answer when the reception takes the conversation", async () => {
    script(async () => {
      await setState("with_reception");
      return text("Tarde demais")();
    });
    expect(await send("Oi")).toMatchObject({ reply: "", handedOff: true });
    expect(await messages()).toEqual([["client", "Oi"]]);
    expect(await conversation()).toMatchObject({
      state: "with_reception",
      agentBusySince: null,
    });
  });

  it("answers NOT_FOUND when the conversation is deleted in the middle", async () => {
    script(async () => {
      await admin.message.deleteMany({ where: { conversationId } });
      await admin.conversation.delete({ where: { id: conversationId } });
      return text("Olá!")();
    });
    expect(await send("Oi")).toEqual({ ok: false, error: "NOT_FOUND" });
  });
});

describe("refusals", () => {
  it.each(["", "   ", "a".repeat(501), "a\u202Eb", null, { body: "Oi" }])(
    "refuses the message %j",
    async (message) => {
      expect(await send(message)).toEqual({ ok: false, error: "INVALID" });
      expect(await messages()).toEqual([]);
    },
  );

  it("refuses the conversation of another store", async () => {
    for (const id of [conversationId, randomUUID(), "x"]) {
      expect(await runAgent(other.userId, id, "Oi", NOW)).toEqual({
        ok: false,
        error: "NOT_FOUND",
      });
    }
    expect(await messages()).toEqual([]);
  });

  it("answers one message at a time", async () => {
    let second: unknown;
    script(async () => {
      second = await send("E aí?");
      return text("Olá!")();
    });
    await send("Oi");
    expect(second).toEqual({ ok: false, error: "BUSY" });
    expect(await messages()).toEqual([
      ["client", "Oi"],
      ["agent", "Olá!"],
    ]);
  });

  it("answers again when the mark of busy was lost", async () => {
    await admin.conversation.update({
      where: { id: conversationId },
      data: { agentBusySince: new Date(NOW.getTime() - 30_000) },
    });
    script(text("Olá!"));
    expect(await send("Oi")).toMatchObject({ ok: true, reply: "Olá!" });
  });

  it.each([
    ["10 in a minute", 10, 0.5],
    ["100 in a day", 100, 60],
  ])("limits a client to %s, in every conversation", async (_, max, ago) => {
    const storeId = store.id;
    const { id } = await admin.conversation.create({
      data: { storeId, clientId },
    });
    const createdAt = new Date(NOW.getTime() - ago * 60_000);
    const sent = (length: number) =>
      admin.message.createMany({
        data: Array.from({ length }, () => ({
          storeId,
          conversationId: id,
          author: "client" as const,
          body: "Oi",
          createdAt,
        })),
      });

    await sent(max - 1);
    script(text("Olá!"));
    expect(await send("Oi")).toMatchObject({ ok: true });
    expect(await send("Oi")).toEqual({ ok: false, error: "LIMIT" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
