import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Typing } from "@/components/typing";
import { getTerms } from "@/lib/terms";
import { ClientMessages, Failed, Opening } from "./client-simulation";
import { Presentation } from "./presentation";

vi.mock("./actions", () => ({ endPresentation: vi.fn() }));
vi.mock("../demo-actions", () => ({ resetDemo: vi.fn() }));
vi.mock("@/components/toast", () => ({ useToast: () => vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({}),
}));

const { t } = getTerms("estetica");
const texts = {
  caption: t("simulacao_rotulo"),
  opening: t("conversa_nova_texto"),
  suggestions: t("sugestoes_demo"),
};

describe("the frame", () => {
  const html = render(
    h(Presentation, {
      storeName: "Estúdio Exemplo",
      texts,
      tabs: "abas",
      children: "tela",
    }),
  );

  it("asks for a larger screen below 1280 px, with a way back", () => {
    expect(html).toContain("precisa de uma tela maior.");
    expect(html).toContain("Use um notebook ou amplie a janela.");
    expect(html).toContain("Voltar ao painel");
  });

  it("says that it is a demonstration, and can start it again", () => {
    expect(html).toContain("Modo apresentação · dados de exemplo");
    expect(html).toContain("Cliente (simulação) · o lead digita aqui");
    expect(html).toContain("Recomeçar a demonstração?");
  });
});

describe("the simulated client", () => {
  it("opens with three suggestions, and asks for no personal data", () => {
    const html = render(h(Opening, { texts, onChoose: vi.fn() }));
    expect(html).toContain("Conversa nova");
    expect(html).toContain("a conversa anterior foi apagada");
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html).not.toMatch(/telefone|seu nome|whatsapp/i);
  });

  it("shows the time, and the marks only on what the client sent", () => {
    const messages = (["client", "business"] as const).map((from) => ({
      id: from,
      from,
      body: `de ${from}`,
      createdAt: "2026-12-24T13:32:00.000Z",
    }));
    const html = render(h(ClientMessages, { messages, name: "Estúdio" }));
    expect(html.match(/10:32/g)).toHaveLength(2);
    expect(html.match(/✓✓/g)).toHaveLength(1);
    expect(html).toContain("Estúdio: ");
  });

  it("keeps what was not sent, to try again", () => {
    const html = render(h(Failed, { text: "Oi", onRetry: vi.fn() }));
    expect(html).toContain("Oi");
    expect(html).toContain("Não foi enviada. Tocar para tentar de novo");
    expect(html).toContain("text-miss-ink");
  });

  it("moves the dots only when the system allows it", () => {
    const html = render(h(Typing, { label: "Digitando" }));
    expect(html.match(/motion-safe:animate-pulse/g)).toHaveLength(3);
    expect(html).not.toMatch(/[" ]animate-pulse/);
  });
});
