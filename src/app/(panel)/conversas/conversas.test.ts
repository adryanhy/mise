import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ConversationList, type Row } from "./conversation-list";
import { Messages, Unsent, type TalkMessage } from "./messages";

const row = (change: Partial<Row>): Row => ({
  id: change.name ?? "1",
  href: "/conversas?conversa=1",
  name: "Renata Costa",
  time: "09:15",
  preview: "Oi",
  isByAgent: false,
  kind: "agent",
  pill: null,
  ...change,
});
const list = (rows: Row[], showsAgent = false) =>
  render(
    h(ConversationList, {
      rows,
      showsAgent,
      hrefs: { you: "/conversas", agent: "/conversas?lista=agente" },
    }),
  );

describe("the list", () => {
  const rows = [
    row({ name: "Renata", kind: "waiting", pill: "Dúvida de saúde" }),
    row({ name: "Paula", kind: "yours", pill: "Com você" }),
    row({ name: "Larissa", kind: "solved" }),
    row({ name: "Simone", kind: "agent" }),
  ];

  it("counts only who waits, and shows also what you took", () => {
    const html = list(rows);
    expect(html).toMatch(/Para você<span[^>]*bg-brand[^>]*>1</);
    expect(html).toMatch(/Com o agente<span[^>]*>2</);
    for (const name of ["Renata", "Paula", "Larissa"]) {
      expect(html).toContain(name);
    }
    expect(html).not.toContain("Simone");
  });

  it("shows only those of the agent in the other filter", () => {
    const html = list(rows, true);
    expect(html).toContain("Simone");
    expect(html).toContain("Larissa");
    expect(html).not.toContain("Renata");
    expect(html).not.toContain("Paula");
  });

  it("marks the one that is open next to it", () => {
    const html = list([row({ name: "Simone", isOpen: true }), rows[3]!], true);
    expect(html.match(/<li><a aria-current="true"/g)).toHaveLength(1);
  });

  it("is all right when nobody waits", () => {
    const html = list([row({ kind: "solved" })]);
    expect(html).toContain("Tudo em dia");
    expect(html).not.toContain("bg-brand");
    expect(list([row({ kind: "yours" })])).not.toContain("Tudo em dia");
    expect(list([], true)).toContain("Nenhuma conversa");
  });
});

describe("the messages", () => {
  const message = (change: Partial<TalkMessage>): TalkMessage => ({
    id: change.body ?? "1",
    author: "agent",
    authorName: null,
    body: "Oi",
    time: "10:08",
    day: "Hoje",
    isFromPriceTable: false,
    ...change,
  });
  const talk = (...messages: Partial<TalkMessage>[]) =>
    render(
      h(Messages, { messages: messages.map(message), clientName: "Renata" }),
    );
  const count = (html: string, text: string) => html.split(text).length - 1;

  it("have one signature for each turn", () => {
    const html = talk(
      { body: "1" },
      { body: "2" },
      { body: "3", author: "client" },
      { body: "4" },
      { body: "5", author: "reception", authorName: "Júlia" },
      { body: "6", author: "reception", authorName: "Recepção" },
    );
    expect(count(html, "Agente Mise")).toBe(2);
    expect(count(html, "Júlia · recepção")).toBe(1);
    expect(html).not.toContain("Recepção · recepção");
  });

  it("name the day only when it is not today or it changes", () => {
    expect(talk({ body: "1" }, { body: "2" })).not.toContain("Hoje");
    const html = talk({ body: "1", day: "qui, 24/12" }, { body: "2" });
    expect(html.indexOf("qui, 24/12")).toBeLessThan(html.indexOf("Hoje"));
  });

  it("say when the price is from the table", () => {
    expect(talk({ isFromPriceTable: true })).toContain("Da tabela de preços");
    expect(talk({})).not.toContain("Da tabela de preços");
  });

  it("say what is not sent yet and what failed", () => {
    expect(render(h(Unsent, { text: "Oi" }))).toContain("Enviando…");
    const failed = render(h(Unsent, { text: "Oi", onRetry: vi.fn() }));
    expect(failed).toContain("Não foi enviada. Tocar para tentar de novo");
    expect(failed).not.toContain("Enviando…");
  });
});
