import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrentStore } from "@/server/auth";
import { isPresenting } from "@/server/presentation";
import { getClinicInfo, getEditableCatalog } from "../demo-actions";
import { HoursEditor } from "./horarios/hours-editor";
import PackagesPage from "./pacotes/page";
import ClinicPage from "./page";
import ProcedurePage from "./procedimentos/[id]/page";
import NewProcedurePage from "./procedimentos/novo/page";
import ProceduresPage from "./procedimentos/page";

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
  getEditableCatalog: vi.fn(),
  createProcedure: vi.fn(),
  updateProcedure: vi.fn(),
  setProcedureActive: vi.fn(),
  deleteProcedure: vi.fn(),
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

const unused = { futureAppointments: 0, hasAppointments: false };
type Catalog = Awaited<ReturnType<typeof getEditableCatalog>>;
const [skin, laser] = info.procedures.map(
  ({ id, name, durationMin, priceCents }) => ({
    ...{ id, name, durationMin, priceCents },
    active: true,
    packages: [] as { id: string; name: string }[],
    ...unused,
  }),
);
const catalog: Catalog = {
  procedures: [skin!, laser!],
  professionals: [
    { ...info.professionals[0]!, active: true, ...unused },
    {
      id: "j",
      name: "Juliana",
      roleLabel: "Esteticista",
      active: true,
      ...unused,
    },
    { id: "x", name: "Beatriz", roleLabel: "", active: false, ...unused },
  ],
  pairs: [{ procedureId: "p1", professionalId: "c", active: true, ...unused }],
  packages: [],
};
/** The catalog with other values in its first procedure. */
const withProcedure = (values: Partial<Catalog["procedures"][number]>) =>
  vi.mocked(getEditableCatalog).mockResolvedValue({
    ...catalog,
    procedures: [{ ...skin!, ...values }, laser!],
  });

beforeEach(() => {
  vi.clearAllMocks();
  env.DEMO_MODE = true;
  vi.mocked(getCurrentStore).mockResolvedValue(store);
  vi.mocked(getClinicInfo).mockResolvedValue(info);
  vi.mocked(getEditableCatalog).mockResolvedValue(catalog);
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
    for (const page of [
      ClinicPage,
      ProceduresPage,
      ProcedurePage,
      NewProcedurePage,
      PackagesPage,
    ]) {
      expect(await show(page)).toBe("");
    }
    expect(getClinicInfo).not.toHaveBeenCalled();
    expect(getEditableCatalog).not.toHaveBeenCalled();
  });
});

describe("the list of procedures", () => {
  it("marks only the row that was just saved", async () => {
    const html = await show(ProceduresPage, { search: { salvo: "p2" } });

    const [first, second] = rows(html, "min");
    expect(text(first!)).toContain("R$ 180,00");
    expect(first).not.toContain("bg-brand-soft");
    expect(text(second!)).toContain("R$ 1.350,00");
    expect(second).toContain("bg-brand-soft");
    expect(second).toContain('href="/clinica/procedimentos/p2"');
  });

  it("opens a new one from the title", async () => {
    const html = await show(ProceduresPage);
    expect(html).toMatch(
      /<a [^>]*aria-label="Novo procedimento"[^>]*href="\/clinica\/procedimentos\/novo"/,
    );
    expect(html).not.toContain("Desativados");
  });

  it("puts the inactive ones at the end, apart", async () => {
    withProcedure({ active: false });
    const html = text(await show(ProceduresPage));

    const [active, inactive] = html.split(/Desativados · /);
    expect(active).toContain("Laser");
    expect(active).not.toContain("Limpeza de pele");
    expect(inactive).toMatch(/^1\|/);
    expect(inactive).toMatch(/Limpeza de pele\|+Desativado · 60 min/);
  });

  it("says what the agent does without prices", async () => {
    vi.mocked(getEditableCatalog).mockResolvedValue({
      ...catalog,
      procedures: [],
    });
    const html = await show(ProceduresPage);
    expect(text(html)).toContain("Nenhum procedimento ainda");
    expect(text(html)).toContain(
      "Sem preços, o agente chama a recepção quando perguntarem.",
    );
    expect(html.match(/procedimentos\/novo/g)).toHaveLength(1);
  });

  it("does not say that there is none when all are inactive", async () => {
    vi.mocked(getEditableCatalog).mockResolvedValue({
      ...catalog,
      procedures: [{ ...skin!, active: false }],
    });
    const html = text(await show(ProceduresPage));
    expect(html).toContain("Nenhum procedimento ativo");
    expect(html).toContain("Desativados · 1");
  });

  it("uses the words of the segment", async () => {
    vi.mocked(getCurrentStore).mockResolvedValue({ ...store, segment: "vet" });
    expect(await show(ProceduresPage)).toContain('aria-label="Novo serviço"');
    expect(await show(NewProcedurePage)).not.toContain("procedimento.");
  });
});

describe("the form of a procedure", () => {
  const NOBODY = "Sem ninguém marcado, o agente não oferece horários";
  const edit = () => show(ProcedurePage, { params: { id: "p1" } });
  /** The state of the checkbox of someone. */
  const isChecked = (html: string, id: string) =>
    new RegExp(`<input[^>]*aria-labelledby="professionalIds-${id}-name"[^>]*>`)
      .exec(html)![0]
      .includes(` checked=""`);

  it("starts with what is saved, and only with who is active", async () => {
    const html = await edit();

    expect(html).toContain('value="Limpeza de pele"');
    expect(html).toContain('value="60"');
    expect(html).toContain('value="R$ 180,00"');
    expect(isChecked(html, "c")).toBe(true);
    expect(isChecked(html, "j")).toBe(false);
    expect(html).not.toContain("Beatriz");
    expect(html).not.toContain(NOBODY);
  });

  it("starts empty for a new one, without the other actions", async () => {
    const html = await show(NewProcedurePage);

    expect(text(html)).toContain("Novo procedimento");
    expect(html.match(/value=""/g)).toHaveLength(3);
    expect(isChecked(html, "c")).toBe(false);
    expect(html).toContain(NOBODY);
    expect(html).not.toContain("Outras ações");
    expect(html).not.toContain("Mudar a duração");
  });

  it("warns when only someone inactive does it", async () => {
    vi.mocked(getEditableCatalog).mockResolvedValue({
      ...catalog,
      pairs: [
        { procedureId: "p1", professionalId: "x", active: true, ...unused },
      ],
    });
    expect(await edit()).toContain(NOBODY);
  });

  it.each([
    [0, null],
    [1, "1 agendamento futuro continua marcado."],
    [3, "3 agendamentos futuros continuam marcados."],
  ])("says what stays with %i future appointments", async (count, message) => {
    const used = { futureAppointments: count, hasAppointments: count > 0 };
    vi.mocked(getEditableCatalog).mockResolvedValue({
      ...catalog,
      procedures: [{ ...skin!, ...used }],
      pairs: [
        { procedureId: "p1", professionalId: "c", active: false, ...used },
      ],
    });
    const html = await edit();

    const [form, sheet] = html.split("<dialog");
    expect(text(sheet!)).toContain("Desativar Limpeza de pele?");
    for (const part of [form!, sheet!]) {
      if (message) expect(text(part)).toContain(message);
      else expect(part).not.toContain("continua");
    }
  });

  it("locks the delete of one with appointments, and says why", async () => {
    expect(await edit()).not.toContain("aria-disabled");
    withProcedure({ hasAppointments: true });
    const html = await edit();

    expect(html).toMatch(/<button[^>]*aria-disabled="true"(?!.*aria-disabled)/);
    expect(html).not.toContain('disabled=""');
    expect(text(html)).toContain(
      "Tem agendamentos. Desative para parar de oferecer.",
    );
  });

  it("offers to bring back an inactive one", async () => {
    withProcedure({ active: false, hasAppointments: true });
    const html = text(await edit());

    expect(html).toContain(
      "Desativado. O agente não oferece este procedimento.",
    );
    expect(html).toContain("Reativar procedimento");
    expect(html).not.toContain("Desativar procedimento");
    expect(html).not.toContain("Desative para");
  });

  it("goes back to the list when the procedure is gone", async () => {
    await expect(
      show(ProcedurePage, { params: { id: "old" } }),
    ).rejects.toThrow("redirect /clinica/procedimentos");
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
