import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, businessNow } from "@/lib/business-date";
import { sendReminder } from "@/server/agent/reminder";
import { resetStore } from "@/server/demo/reset";
import {
  handBack,
  sendAsReception,
  takeOver,
} from "@/server/panel/conversations";
import {
  Browser,
  createAccount,
  db,
  log,
  origin,
  signedIn,
  startApp,
  stopApp,
  stopServer,
  type Account,
} from "./app";

// The whole demo over HTTP, in the presentation, with a fake model.

const PATH = "/api/demo/conversa";
const TRANSFER = "Vou chamar a recepção para te ajudar com isso.";
const FRAME = "Modo apresentação · dados de exemplo";
const fakeModel = fileURLToPath(new URL("fake-model.mjs", import.meta.url));
const ENV = {
  DEMO_MODE: "true",
  ANTHROPIC_API_KEY: "example",
  NODE_OPTIONS: `--import ${fakeModel}`,
};

const stores: string[] = [];
let browser: Browser;
let account: Account;
let storeId: string;
let conversationId: string | null = null;

async function newDemo() {
  const created = await createAccount(`Loja ${randomUUID()}`);
  const { storeId } = await db.storeMember.findUniqueOrThrow({
    where: { userId: created.userId },
  });
  await db.store.update({ where: { id: storeId }, data: { isDemo: true } });
  stores.push(storeId);
  return { account: created, storeId };
}

beforeAll(async () => {
  // For what the tests do without the application.
  vi.stubEnv("DEMO_MODE", "true");
  await startApp(ENV);
  ({ account, storeId } = await newDemo());
  browser = await signedIn(account);
  // The examples, as "Recomeçar demo" writes them.
  await resetStore(account.userId);
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  const where = { storeId: { in: stores } };
  await db.message.deleteMany({ where });
  await db.conversation.deleteMany({ where });
  await db.appointment.deleteMany({ where });
  await db.client.deleteMany({ where });
  await db.package.deleteMany({ where });
  await db.procedureProfessional.deleteMany({ where });
  await db.procedure.deleteMany({ where });
  await db.professional.deleteMany({ where });
  await stopApp();
});

async function open(path: string, from = browser) {
  const { status, html } = await from.request(path);
  expect(status).toBe(200);
  return html;
}

/** The form that has this button. The data in the scripts has no tags. */
function formOf(html: string, button: string) {
  const end = html.indexOf(`>${button}<`);
  const start = html.lastIndexOf("<form", end);
  if (end < 0 || start < 0) throw new Error(`No form ${button}`);
  return html.slice(start, end);
}

async function post(
  body: object,
  { from = browser, headers = {} }: { from?: Browser; headers?: object } = {},
) {
  const { html, ...response } = await from.request(PATH, {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { ...response, answer: JSON.parse(html) };
}

/** Sends as the client, and gives what the client reads then. */
async function say(text: string): Promise<string[]> {
  const { status, answer } = await post({ conversationId, text });
  expect(status).toBe(200);
  expect(Object.keys(answer).sort()).toEqual(["conversationId", "ok"]);
  conversationId = answer.conversationId;
  return read();
}

const viewPath = () => `${PATH}?conversa=${conversationId}`;
async function read(): Promise<string[]> {
  const { status, html, cacheControl } = await browser.request(viewPath());
  expect(status).toBe(200);
  expect(cacheControl).toContain("no-store");
  const { view } = JSON.parse(html);
  expect(view.agentBusy).toBe(false);
  return view.messages.map(
    ({ from, body }: { from: string; body: string }) => `${from}: ${body}`,
  );
}

const lastBooking = () =>
  db.appointment.findFirstOrThrow({
    where: { storeId, client: { name: "Cliente da demo" } },
  });

describe("the presentation", () => {
  it("starts and ends in the clinic, and shows the panel next to the client", async () => {
    expect(await open("/")).not.toContain(FRAME);
    const start = formOf(await open("/clinica"), "Abrir modo apresentação");
    expect(await browser.submit("/clinica", start)).toMatchObject({
      status: 303,
      location: "/",
    });
    for (const path of ["/", "/conversas", "/clinica"]) {
      expect(await open(path)).toContain(FRAME);
    }

    const end = formOf(await open("/clinica"), "Sair do modo apresentação");
    const { location } = await browser.submit("/clinica", end);
    expect(location).toBe("/clinica");
    expect(await open("/")).not.toContain(FRAME);

    await browser.submit("/clinica", start);
    expect(await open("/")).toContain(FRAME);
    // It opens every screen, some of them twice.
  }, 20_000);

  it("asks for the login, and only accepts this site", async () => {
    const visitor = new Browser();
    const message = { conversationId, text: "Oi" };
    expect(await visitor.request(viewPath())).toMatchObject({
      status: 307,
      location: expect.stringMatching(/^\/login/),
    });
    expect((await post(message, { from: visitor })).status).toBe(401);
    const headers = { origin: "https://example.com" };
    expect((await post(message, { headers })).status).toBe(403);
    expect((await post({ conversationId: null, text: "  " })).status).toBe(400);
    expect(
      (await post({ conversationId: randomUUID(), text: "Oi" })).status,
    ).toBe(404);
    const clients = { storeId, name: { startsWith: "Cliente da demo" } };
    expect(await db.client.count({ where: clients })).toBe(0);
  });

  it("answers with the data of the clinic, and with a new price", async () => {
    expect(await say("Quanto custa a drenagem?")).toEqual([
      "client: Quanto custa a drenagem?",
      "business: A drenagem custa R$ 150,00.",
    ]);
    expect(await say("Onde fica?")).toContain(
      "business: Ficamos na Rua Exemplo, 123.",
    );
    await db.procedure.updateMany({
      where: { storeId, name: "Drenagem" },
      data: { priceCents: 17_500 },
    });
    expect(await say("Quanto custa agora?")).toContain(
      "business: A drenagem custa R$ 175,00.",
    );
    // Selected without choosing it.
    const html = await open("/conversas");
    expect(html).toContain("Conversa simulada · começou às");
    expect(html).toMatch(
      /aria-current="true"[^>]*href="\/conversas\?conversa=/,
    );
  });

  it("books a free time, which stands out in the agenda", async () => {
    // Never today, when few times could be left.
    const day = addDays(businessNow(new Date()).date, 1);
    const offers = await say(`Quero drenagem dia ${day}`);
    const offer = /Posso agendar (Drenagem, .+?)\?/.exec(offers.at(-1)!)![1]!;
    expect(await say("sim")).toContain(`business: Agendado: ${offer}.`);

    const { startsAt, endsAt, source, status } = await lastBooking();
    expect({ source, status }).toEqual({ source: "agent", status: "pending" });
    expect(endsAt.getTime() - startsAt.getTime()).toBe(50 * 60_000);
    const { date, time } = businessNow(startsAt);
    expect(offer).toContain(time);
    const html = await open(`/?data=${date}`);
    expect(html).toContain("agendou com o agente, agora");
    expect(html).toContain("animate-new");
  });

  it("asks for the confirmation, and the answer changes the agenda", async () => {
    const { id } = await lastBooking();
    expect(await sendReminder(account.userId, id)).toEqual({ ok: true });
    expect((await read()).at(-1)).toContain("Posso confirmar");
    expect((await say("confirmo")).at(-1)).toContain("Confirmado: Drenagem");
    expect((await lastBooking()).status).toBe("confirmed");
  });

  it("calls the reception, which answers without a name", async () => {
    expect(await say("Tem estacionamento?")).toContain(`business: ${TRANSFER}`);
    // The list follows the conversation.
    const html = await open("/conversas");
    expect(html).toContain("O agente chamou você");
    expect(html.match(/Assumir conversa/g)).toHaveLength(1);

    const id = conversationId!;
    const author = { id: account.userId, name: "Pessoa da Recepção" };
    expect(await takeOver(author, id)).toEqual({ ok: true });
    await sendAsReception(author, id, "Tem sim, na rua.");
    expect(await read()).toContain("business: Tem sim, na rua.");
    const { html: view } = await browser.request(viewPath());
    expect(view).not.toMatch(/Recepção|reception/);
    expect(view).not.toContain(account.email);
    expect(await open("/conversas")).toContain("Devolver ao agente");

    // Without the agent, the client still writes.
    expect((await say("Obrigada")).at(-1)).toBe("client: Obrigada");
    expect(await handBack(author, id)).toEqual({ ok: true });
  });

  it("shows only the store of the session", async () => {
    const other = await newDemo();
    const visitor = await signedIn(other.account);
    expect((await visitor.request(viewPath())).status).toBe(404);
    const sent = await post({ conversationId, text: "Oi" }, { from: visitor });
    expect(sent.status).toBe(404);
  });

  it("forgets the conversation when the demo starts again", async () => {
    expect(await resetStore(account.userId)).toMatchObject({ ok: true });
    expect((await browser.request(viewPath())).status).toBe(404);
    expect(await open("/conversas")).toContain("Nenhuma conversa aberta");
  });

  it("never writes the conversation to the log", () => {
    expect(log).not.toMatch(/drenagem|estacionamento|Obrigada/i);
  });

  it("does not exist in a real store, nor without DEMO_MODE", async () => {
    const real = await signedIn(await createAccount(`Loja ${randomUUID()}`));
    real.cookies.set("apresentacao", "1");
    expect(await open("/", real)).not.toContain(FRAME);
    const text = "Oi";
    const sent = await post({ conversationId: null, text }, { from: real });
    expect(sent.status).toBe(404);

    await stopServer();
    await startApp({ ...ENV, DEMO_MODE: "false" });
    expect(await open("/")).not.toContain(FRAME);
    expect(await open("/clinica")).not.toContain("modo apresentação");
    expect((await post({ conversationId: null, text })).status).toBe(404);
    expect((await browser.request(viewPath())).status).toBe(404);
    expect(await db.message.count({ where: { storeId, body: text } })).toBe(0);
  }, 60_000);
});
