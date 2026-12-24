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
  ConversationState,
  MessageAuthor,
  PrismaClient,
} from "@/generated/prisma/client";
import { businessInstant } from "@/lib/business-date";
import { runAgent } from "@/server/agent/run";
// eslint-disable-next-line no-restricted-imports -- closes the pool that withUserStore leaves open
import { getDb } from "@/server/db";
import { resetStore } from "@/server/demo/reset";
import { createLocalAdminClient } from "../../prisma/local-admin";

const store = { id: randomUUID(), userId: randomUUID() };
const other = { id: randomUUID(), userId: randomUUID() };
const ids = [store.id, other.id];
/** A Tuesday. */
const NOW = businessInstant("2026-12-22", "10:12");
const TRANSFER = "Vou chamar a recepção para te ajudar com isso.";
const HEALTH = "Essa dúvida é melhor com a nossa equipe. Já chamei a recepção.";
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
      await say(index % 2 ? "agent" : "client", `m${index}`, index * 90);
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
    script(use(drainage()), text("Agendado!"));

    expect(await send("Sim")).toMatchObject({
      reply: "Agendado!",
      actions: [{ tool: "agendar", ok: true }],
      handedOff: false,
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
    script(
      use(drainage({ cliente_id: renata.id, clientId: renata.id })),
      text("Agendado!"),
    );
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
    script(use(drainage(), drainage()), text("Agendado!"));
    expect(await send("sim")).toMatchObject({
      actions: [{ ok: true }, { ok: false }],
    });
    expect(await bookings()).toHaveLength(1);
  });

  it("tells the client about the booking when the answer fails after it", async () => {
    await say("agent", OFFER);
    script(use(drainage()), () => new Response("", { status: 529 }));
    expect(await send("sim")).toMatchObject({
      reply: `Agendado: Drenagem, terça-feira, 29/12, às 10:00, com Juliana. ${TRANSFER}`,
      handedOff: true,
    });
    expect(await bookings()).toHaveLength(1);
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
