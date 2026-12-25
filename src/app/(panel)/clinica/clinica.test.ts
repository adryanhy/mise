import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrentStore } from "@/server/auth";
import { isPresenting } from "@/server/presentation";
import { getClinicInfo } from "../demo-actions";
import { HoursEditor } from "./horarios/hours-editor";
import PackagesPage from "./pacotes/page";
import ClinicPage from "./page";
import PricePage from "./procedimentos/[id]/page";
import PricesPage from "./procedimentos/page";

const env = vi.hoisted(() => ({ DEMO_MODE: true }));
const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect ${path}`);
  }),
}));
vi.mock("@/lib/env", () => ({ getEnv: () => env }));
vi.mock("@/server/auth", () => ({ getCurrentStore: vi.fn() }));
vi.mock("@/server/presentation", () => ({ isPresenting: vi.fn() }));
vi.mock("../apresentacao/actions", () => ({
  startPresentation: vi.fn(),
  endPresentation: vi.fn(),
}));
vi.mock("../demo-actions", () => ({
  getClinicInfo: vi.fn(),
  resetDemo: vi.fn(),
  updateHours: vi.fn(),
  updatePrice: vi.fn(),
}));
vi.mock("../sign-out", () => ({ SignOut: () => "Sair" }));
vi.mock("@/components/toast", () => ({ useToast: () => vi.fn() }));
vi.mock("next/navigation", () => ({ redirect, useRouter: () => ({}) }));

const store = { name: "Estúdio Exemplo", segment: "estetica", isDemo: true };
const info: Awaited<ReturnType<typeof getClinicInfo>> = {
  clinic: {
    name: store.name,
    segment: store.segment,
    addressLine: "Rua Exemplo, 123",
    addressDistrict: "Centro",
    addressReference: null,
    phone: null,
    slotStepMin: 30,
  },
  hours: {
    scheduleUpdatedAt: "2026-01-02T03:04:05.678Z",
    weekdays: [{ weekday: 1, opensAt: "09:00", closesAt: "19:00" }],
  },
  procedures: [
    {
      id: "p1",
      name: "Limpeza de pele",
      durationMin: 60,
      priceCents: 18_000,
      professionalIds: ["c"],
    },
    {
      id: "p2",
      name: "Laser",
      durationMin: 30,
      priceCents: 135_000,
      professionalIds: ["c"],
    },
  ],
  professionals: [
    { id: "c", name: "Dra. Camila", roleLabel: "Biomédica esteta" },
  ],
  packages: [
    {
      id: "k",
      procedureId: "p2",
      name: "Pacote de laser",
      sessionsTotal: 6,
      priceCents: 65_000,
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  env.DEMO_MODE = true;
  vi.mocked(getCurrentStore).mockResolvedValue(store);
  vi.mocked(getClinicInfo).mockResolvedValue(info);
});

type Page = (props: never) => Promise<ReactNode>;
const show = async (page: Page, { params = {}, search = {} } = {}) =>
  render(
    await page({
      params: Promise.resolve(params),
      searchParams: Promise.resolve(search),
    } as never),
  );
const text = (html: string) => html.replace(/<[^>]*>/g, "|");
/** The rows of the lists that have this text. */
const rows = (html: string, part: string) =>
  [...html.matchAll(/<li.*?<\/li>/g)]
    .map(([row]) => row)
    .filter((row) => row.includes(part));

describe("the clinic", () => {
  it("shows what the agent knows, and opens only what has a screen", async () => {
    const html = await show(ClinicPage);

    expect(text(html)).toContain("Estúdio Exemplo · dados de exemplo");
    expect(text(html)).toContain("Seg, 9h às 19h");
    expect(html.match(/href="[^"]*"/g)).toEqual([
      'href="/clinica/horarios"',
      'href="/clinica/procedimentos"',
      'href="/clinica/pacotes"',
    ]);
    for (const title of ["Rua Exemplo, 123 · Centro", "O que o agente não"]) {
      expect(rows(html, title)[0]).toContain("Só leitura");
    }
    expect(rows(html, "Dra. Camila")[0]).toContain("Biomédica esteta");
    expect(html).toContain("Pacotes (exemplo)");
  });

  it.each([
    ["without DEMO_MODE", false, true],
    ["in a real store", true, false],
  ])("has no demo %s", async (_case, mode, isDemo) => {
    env.DEMO_MODE = mode;
    vi.mocked(getCurrentStore).mockResolvedValue({ ...store, isDemo });
    const html = await show(ClinicPage);

    expect(html).not.toContain("exemplo");
    expect(html).not.toContain("Recomeçar");
    expect(html).not.toContain("modo apresentação");
  });

  it("opens the presentation, and ends it", async () => {
    expect(await show(ClinicPage)).toContain("Abrir modo apresentação");
    vi.mocked(isPresenting).mockResolvedValueOnce(true);
    const html = await show(ClinicPage);
    expect(html).toContain("Sair do modo apresentação");
    expect(html).not.toContain("Abrir modo apresentação");
  });

  it("asks before it restarts the demo", async () => {
    const html = await show(ClinicPage);

    const sheet = html.slice(html.indexOf("<dialog"));
    expect(sheet).toContain("Recomeçar a demonstração?");
    expect(sheet).toContain("Não dá para desfazer.");
    expect(sheet).toContain("Cancelar");
  });

  it("shows nothing without access", async () => {
    vi.mocked(getCurrentStore).mockResolvedValue(null);
    for (const page of [ClinicPage, PricesPage, PricePage, PackagesPage]) {
      expect(await show(page)).toBe("");
    }
    expect(getClinicInfo).not.toHaveBeenCalled();
  });
});

describe("the prices", () => {
  it("marks only the row that was just saved", async () => {
    const html = await show(PricesPage, { search: { salvo: "p2" } });

    const [first, second] = rows(html, "min");
    expect(text(first!)).toContain("R$ 180,00");
    expect(first).not.toContain("bg-brand-soft");
    expect(text(second!)).toContain("R$ 1.350,00");
    expect(second).toContain("bg-brand-soft");
    expect(second).toContain('href="/clinica/procedimentos/p2"');
  });

  it("says what the agent does without prices", async () => {
    vi.mocked(getClinicInfo).mockResolvedValue({ ...info, procedures: [] });
    expect(text(await show(PricesPage))).toContain(
      "Sem preços, o agente chama a recepção quando perguntarem.",
    );
  });

  it("edits the price and only shows the duration", async () => {
    const html = await show(PricePage, { params: { id: "p1" } });

    expect(html.match(/<input/g)).toHaveLength(1);
    expect(html).toContain('value="R$ 180,00"');
    expect(text(html)).toMatch(/60 min\|+Só leitura/);
  });

  it("goes back to the list when the procedure is gone", async () => {
    await expect(show(PricePage, { params: { id: "old" } })).rejects.toThrow(
      "redirect /clinica/procedimentos",
    );
  });
});

it("the packages never count used sessions", async () => {
  const html = await show(PackagesPage);
  expect(text(rows(html, "Pacote de laser")[0]!)).toMatch(
    /Pacote de laser\|+6 sessões\|+R\$ 650,00/,
  );
});

describe("the hours", () => {
  const showDays = (...filled: { opensAt: string; closesAt: string }[]) => {
    const closed = { opensAt: "", closesAt: "" };
    const weekdays = Array.from({ length: 7 }, (_, i) => filled[i] ?? closed);
    const current = { scheduleUpdatedAt: "", weekdays };
    return text(render(createElement(HoursEditor, { current })));
  };

  it("says which days are open, closed or wrong", () => {
    const html = showDays(
      { opensAt: "09:00", closesAt: "08:00" },
      { opensAt: "09:00", closesAt: "19:00" },
      { opensAt: "09:00", closesAt: "09:00" },
      { opensAt: "09:00", closesAt: "" },
    );
    expect(html).toMatch(/Segunda\|+Aberto/);
    expect(html).toMatch(/Quinta\|+Fechado/);
    const endsTooSoon = "O fim precisa ser depois do início\\.";
    expect(html).toMatch(new RegExp(`Domingo\\|+${endsTooSoon}`));
    expect(html).toMatch(new RegExp(`Terça\\|+${endsTooSoon}`));
    expect(html).toMatch(/Quarta\|+Confira o horário/);
    expect(html).not.toContain("Nenhum dia aberto");
  });

  it("warns when every day is closed", () => {
    expect(showDays()).toContain("Nenhum dia aberto.");
  });
});
