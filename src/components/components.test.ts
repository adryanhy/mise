import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FormError } from "./form-error";
import { PasswordInput } from "./password-input";
import { EmptyState, ErrorState } from "./screen-state";
import { Loading, Skeleton } from "./skeleton";
import { StatusPill } from "./status-pill";
import { Tabs } from "./tabs";
import { ToastProvider } from "./toast";

const { usePathname, useSearchParams } = vi.hoisted(() => ({
  usePathname: vi.fn(),
  useSearchParams: vi.fn(),
}));
vi.mock("next/navigation", () => ({ usePathname, useSearchParams }));

beforeEach(() => {
  usePathname.mockReturnValue("/");
  useSearchParams.mockReturnValue(new URLSearchParams());
});

describe("Tabs", () => {
  const tabs = (path: string, waiting?: number) => {
    usePathname.mockReturnValue(path);
    return render(h(Tabs, { clinicLabel: "Clínica", waiting }));
  };
  const active = (html: string) =>
    [...html.matchAll(/<a [^>]*>/g)]
      .map(([link]) => link)
      .filter((link) => link.includes("aria-current"))
      .map((link) => [
        /href="([^"]*)"/.exec(link)?.[1],
        /aria-current="([^"]*)"/.exec(link)?.[1],
      ]);

  it.each([
    ["/", "/", "page"],
    ["/agendar", "/", "true"],
    ["/conversas", "/conversas", "page"],
    ["/conversas/123", "/conversas", "true"],
    ["/clinica", "/clinica", "page"],
    ["/clinica/horarios", "/clinica", "true"],
    ["/configuracoes", "/clinica", "true"],
  ])("in %s marks only %s", (path, href, current) => {
    expect(active(tabs(path))).toEqual([[href, current]]);
  });

  it("marks nothing in another page", () => {
    expect(active(tabs("/clinicas"))).toEqual([]);
    expect(active(tabs("/demo/tecnico"))).toEqual([]);
  });

  it("leaves the place on the phone to an open conversation", () => {
    expect(tabs("/conversas")).not.toContain("max-md:hidden");
    useSearchParams.mockReturnValue(new URLSearchParams("conversa=1"));
    expect(tabs("/conversas")).toContain("max-md:hidden");
  });

  it("leaves it to the screens that open from the clinic", () => {
    expect(tabs("/clinica")).not.toContain("max-md:hidden");
    expect(tabs("/clinica/horarios")).toContain("max-md:hidden");
  });

  it("says how many conversations wait, but never zero", () => {
    expect(tabs("/", 2)).toContain('2<span class="sr-only"> para você</span>');
    expect(tabs("/", 0)).not.toContain("para você");
    expect(tabs("/")).not.toContain("para você");
  });
});

describe("the states of a screen", () => {
  it("shows an empty one without an alert", () => {
    const html = render(
      h(EmptyState, {
        icon: "calendar",
        title: "Nada hoje",
        action: h("button", null, "Agendar"),
      }),
    );
    expect(html).toMatch(/<h2[^>]*>Nada hoje<\/h2>/);
    expect(html).toContain("Agendar");
    expect(html).not.toContain('role="alert"');
  });

  it("announces an error and offers another try", () => {
    const html = render(h(ErrorState, { what: "a agenda", onRetry: vi.fn() }));
    expect(html).toContain('role="alert"');
    expect(html).toContain("Não deu para carregar a agenda");
    expect(html).toContain("Tentar de novo");
  });

  it("says what is loading, and hides the shapes", () => {
    const html = render(
      h(Loading, {
        label: "Carregando a agenda",
        children: h(Skeleton, { className: "h-13" }),
      }),
    );
    expect(html).toMatch(/^<div aria-busy="true"><p role="status"/);
    expect(html).toContain("Carregando a agenda");
    expect(html).toContain('<div aria-hidden="true"><div class="');
    // It stops with "reduce motion".
    expect(html).toContain("motion-safe:animate-pulse");
  });
});

it.each(["ok", "pending", "missed", "neutral"] as const)(
  "the pill %s has an icon and never the color of the brand",
  (tone) => {
    const html = render(h(StatusPill, { tone, children: "Texto" }));
    expect(html).toContain("<svg");
    expect(html).toContain("Texto");
    expect(html).not.toContain("brand");
  },
);

it("the regions for messages exist before the message", () => {
  expect(render(h(FormError, { id: "e", children: undefined }))).toBe(
    '<div id="e" role="alert"></div>',
  );
  const page = render(h(ToastProvider, { children: "Tela" }));
  expect(page).toMatch(/^Tela<div role="status"[^>]*><\/div>$/);
});

it("the password starts hidden", () => {
  const html = render(h(PasswordInput, { id: "password", name: "password" }));
  expect(html).toContain('type="password"');
  expect(html).toContain('Mostrar<span class="sr-only"> senha</span>');
});
