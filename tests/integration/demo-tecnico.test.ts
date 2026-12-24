import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, businessNow } from "@/lib/business-date";
import {
  Browser,
  createAccount,
  db,
  log,
  signedIn,
  startApp,
  stopApp,
  stopServer,
  type Account,
} from "./app";

// The whole demo over HTTP, on /demo/tecnico, with a fake model.

const PATH = "/demo/tecnico";
const TRANSFER = "Vou chamar a recepção para te ajudar com isso.";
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
  await startApp(ENV);
  ({ account, storeId } = await newDemo());
  browser = await signedIn(account);
  await act("recomecar");
}, 60_000);

afterAll(async () => {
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

/** The page that the last action opened. */
let current = PATH;
async function read(path = current) {
  const { status, html } = await browser.request(path);
  expect(status).toBe(200);
  return html;
}

/** The form of an action, the first one after `near`. */
function formOf(html: string, action: string, near = "") {
  const from = html.indexOf(near);
  const start = html.lastIndexOf(
    "<form",
    html.indexOf(`data-acao="${action}"`, from),
  );
  if (from < 0 || start < 0) throw new Error(`No form ${action}`);
  return html.slice(start, html.indexOf("</form>", start));
}

async function act(
  action: string,
  fields: Record<string, string> = {},
  near = "",
) {
  const form = formOf(await read(), action, near);
  const { status, location } = await browser.submit(current, form, fields);
  expect(status).toBe(303);
  current = location!;
  return new URL(current, "http://localhost").searchParams.get("resultado");
}

/** Opens a page of the panel by its parameters, and keeps the conversation. */
function open(changes: Record<string, string>) {
  const url = new URL(current, "http://localhost");
  for (const [name, value] of Object.entries(changes)) {
    url.searchParams.set(name, value);
  }
  current = url.pathname + url.search;
}

/** A part of the page as text. */
function section(html: string, id: string) {
  const start = html.indexOf(`<section id="${id}"`);
  return html
    .slice(start, html.indexOf("</section>", start))
    .replace(/<form.*?<\/form>/gs, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}
const lastBooking = () =>
  db.appointment.findFirstOrThrow({
    where: { storeId, client: { name: "Cliente da demo 1" } },
  });

describe("/demo/tecnico", () => {
  it("asks for the login", async () => {
    const visitor = new Browser();
    expect(await visitor.request(PATH)).toMatchObject({
      status: 307,
      location: expect.stringMatching(/^\/login/),
    });
    // The form of the user, without the session.
    const { html } = await browser.request(PATH);
    const before = await db.message.count({ where: { storeId } });
    const form = formOf(html, "cliente");
    await visitor.submit(PATH, form, { texto: "Oi" });
    expect(await db.message.count({ where: { storeId } })).toBe(before);
  });

  it("answers with the data of the clinic", async () => {
    expect(await act("cliente", { texto: "Quanto custa a drenagem?" })).toBe(
      "OK",
    );
    expect(section(await read(), "cliente")).toContain(
      "A drenagem custa R$ 150,00.",
    );
    await act("cliente", { texto: "Onde fica?" });
    expect(section(await read(), "cliente")).toContain(
      "Ficamos na Rua Exemplo, 123.",
    );
  });

  it("uses a new price in the next answer", async () => {
    const { id } = await db.procedure.findFirstOrThrow({
      where: { storeId, name: "Drenagem" },
    });
    const near = `data-procedimento="${id}"`;
    expect(await act("preco", { preco: "grátis" }, near)).toBe("INVALID");
    expect(await act("preco", { preco: "175" }, near)).toBe("OK");
    await act("cliente", { texto: "Quanto custa agora?" });
    expect(section(await read(), "cliente")).toContain(
      "A drenagem custa R$ 175,00.",
    );
  });

  it("books a free time, which shows in the agenda", async () => {
    // Never today, when few times could be left.
    const day = addDays(businessNow(new Date()).date, 1);
    await act("cliente", { texto: `Quero drenagem dia ${day}` });
    const offer = /Posso agendar (Drenagem, .+?)\?/.exec(
      section(await read(), "cliente"),
    )![1]!;
    await act("cliente", { texto: "sim" });
    expect(section(await read(), "cliente")).toContain(`Agendado: ${offer}.`);

    const { startsAt, endsAt, source, status } = await lastBooking();
    expect({ source, status }).toEqual({ source: "agent", status: "pending" });
    expect(endsAt.getTime() - startsAt.getTime()).toBe(50 * 60_000);
    const { date, time } = businessNow(startsAt);
    expect(offer).toContain(time);
    open({ dia: date });
    expect(section(await read(), "agenda")).toContain(
      `${time} Cliente da demo 1, Drenagem, Juliana, pending, novo`,
    );
  });

  it("asks for the confirmation, and the answer changes the agenda", async () => {
    const { id } = await lastBooking();
    const near = `data-agendamento="${id}"`;
    expect(await act("lembrar", {}, near)).toBe("OK");
    expect(section(await read(), "cliente")).toContain("Posso confirmar");
    await act("cliente", { texto: "confirmo" });
    const html = await read();
    expect(section(html, "cliente")).toContain("Confirmado: Drenagem");
    expect(section(html, "agenda")).toContain(
      "Cliente da demo 1, Drenagem, Juliana, confirmed",
    );
  });

  it("calls the reception, which answers and gives it back", async () => {
    await act("cliente", { texto: "Tem estacionamento?" });
    let html = await read();
    expect(section(html, "cliente")).toContain(TRANSFER);
    expect(section(html, "conversas")).toMatch(
      /Conversas Cliente da demo 1 needs_reception \(unknown\)/,
    );

    expect(await act("responder", { texto: "Oi" })).toBe("NOT_ALLOWED");
    expect(await act("assumir")).toBe("OK");
    expect(await act("responder", { texto: "Tem sim, na rua." })).toBe("OK");
    html = await read();
    expect(section(html, "conversas")).toContain(
      "reception (Recepção): Tem sim, na rua.",
    );
    expect(section(html, "cliente")).toContain("estúdio: Tem sim, na rua.");
    expect(section(html, "cliente")).not.toContain("Recepção");
    // The e-mail of the account is not a signature.
    expect(html).not.toContain(account.email);

    expect(await act("devolver")).toBe("OK");
    expect(await act("desfazer_devolver")).toBe("OK");
    expect(section(await read(), "conversas")).toContain(
      "Cliente da demo 1: with_reception",
    );
  });

  it("books for the reception, and undoes it", async () => {
    const html = await read();
    const form = formOf(html, "agendar");
    const slot = /<option value="([^"|]+\|[^"]+)"/.exec(form)![1]!;
    const client = { nome: "Pessoa Fictícia", telefone: "(11) 90000-0099" };
    const count = () => db.appointment.count({ where: { storeId } });
    const before = await count();

    expect(await act("agendar", { horario: slot, ...client })).toBe("OK");
    expect(await count()).toBe(before + 1);
    expect(await act("agendar", { horario: slot, ...client })).toBe(
      "SLOT_TAKEN",
    );
    // The error page has no undo, so it goes back to the one of the booking.
    const { id } = await db.appointment.findFirstOrThrow({
      where: { storeId, client: { name: client.nome } },
    });
    open({ agendamento: id });
    expect(await act("desfazer_agendar")).toBe("OK");
    expect(await count()).toBe(before);
  });

  it("shows only the store of the session", async () => {
    const other = await newDemo();
    const visitor = await signedIn(other.account);
    const { html, status } = await visitor.request(current);
    expect(status).toBe(200);
    expect(html).not.toContain("Cliente da demo 1");
  });

  it("starts the demo again", async () => {
    expect(await act("recomecar")).toBe("OK");
    const html = await read();
    expect(html).not.toContain("Cliente da demo 1");
    // The examples of today go to the next open day, the first one of the list.
    const [, day = ""] = /dia=(\d{4}-\d\d-\d\d)/.exec(
      html.slice(html.indexOf('id="agenda"')),
    )!;
    open({ dia: day });
    expect(section(await read(), "agenda")).toContain("sessão 4 de 10");
  });

  it("never writes the conversation to the log", () => {
    expect(log).not.toMatch(/drenagem|estacionamento|Pessoa Fictícia/i);
  });

  it("does not exist without DEMO_MODE", async () => {
    const form = formOf(await read(), "recomecar");
    await stopServer();
    await startApp({ ...ENV, DEMO_MODE: "false" });
    const messages = () => db.message.findMany({ where: { storeId } });
    const before = await messages();
    expect((await browser.request(PATH)).status).toBe(404);
    expect((await browser.submit(PATH, form)).status).toBe(404);
    expect(await messages()).toEqual(before);
  }, 60_000);
});
