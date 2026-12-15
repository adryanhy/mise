import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- closes the pool of withUserStore
import { getDb } from "@/server/db";
import { getStoreSettings, updateStoreSettings } from "@/server/store/settings";
import { StoreAccessError } from "@/server/with-store";
import {
  Browser,
  createAccount,
  db,
  log,
  signedIn,
  startApp,
  stopApp,
  type Account,
} from "./app";

const PATH = "/configuracoes";
// Made up. It must never be in a log or in an error.
const PIX_KEY = "chave.exemplo@example.com";

type Input = Parameters<typeof updateStoreSettings>[1];

beforeAll(() => startApp(), 60_000);

afterAll(async () => {
  await stopApp();
  await getDb().$disconnect();
});

const newAccount = () => createAccount(`Loja ${randomUUID()}`);

async function storeOf({ userId }: Account) {
  const { store } = await db.storeMember.findUniqueOrThrow({
    where: { userId },
    include: { store: true },
  });
  return store;
}

async function inputFor(
  account: Account,
  changes: Partial<Input> = {},
): Promise<Input> {
  const { updatedAt } = await getStoreSettings(account.userId);
  return {
    name: "Loja Nova",
    pixKeyType: "email",
    pixKey: PIX_KEY,
    depositBps: 3000,
    deliveryFeeCents: 1250,
    cancellationPolicy: "Sem devolução.",
    updatedAt,
    ...changes,
  };
}

/** Makes the database refuse every change of one store. */
async function whileDatabaseFails(account: Account, fn: () => Promise<void>) {
  const { id } = await storeOf(account);
  await db.$executeRawUnsafe(
    `ALTER TABLE app.store ADD CONSTRAINT test_refuse CHECK (id <> '${id}') NOT VALID`,
  );
  try {
    await fn();
  } finally {
    await db.$executeRawUnsafe(
      "ALTER TABLE app.store DROP CONSTRAINT test_refuse",
    );
  }
}

describe("store settings", () => {
  it("of a new store ask for a deposit of 50% and have no fee", async () => {
    const account = await newAccount();

    expect(await getStoreSettings(account.userId)).toEqual({
      name: account.storeName,
      pixKeyType: null,
      pixKey: null,
      depositBps: 5000,
      deliveryFeeCents: null,
      cancellationPolicy: null,
      updatedAt: expect.any(String),
    });
  });

  it("are saved in the store, with the key normalized", async () => {
    const account = await newAccount();
    const input = await inputFor(account, {
      pixKeyType: "phone",
      pixKey: "(11) 91234-5678",
    });
    const result = await updateStoreSettings(account.userId, input);

    expect(result.ok).toBe(true);
    expect(await getStoreSettings(account.userId)).toEqual({
      ...input,
      pixKey: "+5511912345678",
      updatedAt: result.ok && result.updatedAt,
    });
    expect(await storeOf(account)).toMatchObject({
      pixKeyType: "phone",
      pixKey: "+5511912345678",
      depositBps: 3000,
      deliveryFeeCents: 1250,
    });
  });

  it("keep a free delivery apart from a fee that is not set", async () => {
    const account = await newAccount();
    for (const deliveryFeeCents of [0, null]) {
      const input = await inputFor(account, { deliveryFeeCents });
      expect(await updateStoreSettings(account.userId, input)).toMatchObject({
        ok: true,
      });
      expect((await storeOf(account)).deliveryFeeCents).toBe(deliveryFeeCents);
    }
  });

  it("fit the limits of the database", async () => {
    const account = await newAccount();
    const input = await inputFor(account, {
      name: "🎂".repeat(80),
      pixKey: `${"a".repeat(65)}@example.com`,
      depositBps: 10_000,
      deliveryFeeCents: 100_000,
      cancellationPolicy: "🎂".repeat(1000),
    });

    expect(await updateStoreSettings(account.userId, input)).toMatchObject({
      ok: true,
    });
  });

  it("are validated again on the server", async () => {
    const account = await newAccount();
    const before = await storeOf(account);
    const result = await updateStoreSettings(
      account.userId,
      await inputFor(account, { name: " ", depositBps: 10_001 }),
    );

    expect(result).toMatchObject({
      ok: false,
      reason: "INVALID",
      issues: [{ path: ["name"] }, { path: ["depositBps"] }],
    });
    expect(await storeOf(account)).toEqual(before);
  });

  it("are not saved over a newer version", async () => {
    const account = await newAccount();
    const old = await inputFor(account);
    await updateStoreSettings(account.userId, old);
    const before = await storeOf(account);

    expect(
      await updateStoreSettings(account.userId, { ...old, name: "Antiga" }),
    ).toEqual({ ok: false, reason: "CONFLICT" });
    expect(await storeOf(account)).toEqual(before);
  });

  it("are saved once when two requests arrive together", async () => {
    const account = await newAccount();
    const input = await inputFor(account);
    const results = await Promise.all(
      ["Primeira", "Segunda"].map((name) =>
        updateStoreSettings(account.userId, { ...input, name }),
      ),
    );

    expect(results.map(({ ok }) => ok).sort()).toEqual([false, true]);
    const winner = results[0]?.ok ? "Primeira" : "Segunda";
    expect((await storeOf(account)).name).toBe(winner);
  });

  it("always get a later version, even with the clock behind", async () => {
    const account = await newAccount();
    const { id } = await storeOf(account);
    const future = new Date(Date.now() + 3_600_000);
    await db.store.update({ where: { id }, data: { updatedAt: future } });

    await updateStoreSettings(account.userId, await inputFor(account));
    expect((await storeOf(account)).updatedAt.getTime()).toBe(
      future.getTime() + 1,
    );
  });

  it("of another store cannot be changed with a forged id", async () => {
    const [accountA, accountB] = [await newAccount(), await newAccount()];
    const before = await storeOf(accountB);
    const forged = {
      ...(await inputFor(accountA)),
      id: before.id,
      storeId: before.id,
      userId: accountB.userId,
    };

    expect(await updateStoreSettings(accountA.userId, forged)).toMatchObject({
      ok: true,
    });
    expect((await storeOf(accountA)).name).toBe("Loja Nova");
    expect(await storeOf(accountB)).toEqual(before);
  });

  it("are refused to a user without a store", async () => {
    const other = await newAccount();
    const { userId } = await createAccount();

    await expect(getStoreSettings(userId)).rejects.toThrow(StoreAccessError);
    await expect(
      updateStoreSettings(userId, await inputFor(other)),
    ).rejects.toThrow(StoreAccessError);
  });

  it("keep the Pix key out of a database error", async () => {
    const account = await newAccount();
    const input = await inputFor(account);
    await whileDatabaseFails(account, async () => {
      const error = await updateStoreSettings(account.userId, input).then(
        () => null,
        (reason: unknown) => reason as Error,
      );

      expect(error?.message).toContain("could not be saved");
      expect(error).not.toHaveProperty("cause");
      expect(`${error?.stack}${JSON.stringify(error)}`).not.toContain(PIX_KEY);
    });
  });
});

describe("settings page", () => {
  const fields = {
    name: "Loja da Página",
    pixKeyType: "email",
    pixKey: PIX_KEY,
    deposit: "33,5",
    deliveryFee: "0",
    cancellationPolicy: "Sem devolução.",
  };

  // The header has another form, to sign out.
  const mainOf = (html: string) => html.slice(html.indexOf("<main"));
  const inputOf = (html: string, name: string) =>
    new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(html)?.[0];

  async function open(account: Account) {
    const browser = await signedIn(account);
    const { status, html } = await browser.request(PATH);
    expect(status).toBe(200);
    return { browser, html: mainOf(html) };
  }

  it("shows the current values, with a deposit of 50% by default", async () => {
    const account = await newAccount();
    const { html } = await open(account);

    expect(inputOf(html, "name")).toContain(`value="${account.storeName}"`);
    expect(inputOf(html, "deposit")).toContain('value="50"');
    expect(inputOf(html, "deliveryFee")).toContain('value=""');
  });

  it("saves and shows the new values", async () => {
    const account = await newAccount();
    const { browser, html } = await open(account);
    const response = await browser.submit(PATH, html, fields);

    expect(response.status).toBe(200);
    expect(response.html).toContain("Configurações salvas.");
    expect(await storeOf(account)).toMatchObject({
      name: "Loja da Página",
      pixKeyType: "email",
      pixKey: PIX_KEY,
      depositBps: 3350,
      deliveryFeeCents: 0,
      cancellationPolicy: "Sem devolução.",
    });
    expect((await browser.request("/")).html).toContain("Loja da Página");
    const again = mainOf((await browser.request(PATH)).html);
    expect(inputOf(again, "deposit")).toContain('value="33,50"');
    expect(inputOf(again, "deliveryFee")).toContain('value="0,00"');
    expect(again).toMatch(/<option value="email" selected/);
  });

  it("ignores another store or user sent by the browser", async () => {
    const [accountA, accountB] = [await newAccount(), await newAccount()];
    const before = await storeOf(accountB);
    const { browser, html } = await open(accountA);
    const forged = { storeId: before.id, userId: accountB.userId };
    const path = `${PATH}?${new URLSearchParams(forged)}`;
    await browser.submit(path, html, { ...fields, ...forged, id: before.id });

    expect((await storeOf(accountA)).pixKey).toBe(PIX_KEY);
    expect(await storeOf(accountB)).toEqual(before);
    expect((await browser.request(path)).html).not.toContain(
      accountB.storeName,
    );
  });

  it("neither reads nor saves without a session", async () => {
    const account = await newAccount();
    const before = await storeOf(account);
    const { html } = await open(account);
    // The session ended while the form was open.
    const visitor = new Browser();

    const read = await visitor.request(PATH);
    expect(read.status).toBe(307);
    expect(read.location).toBe("/login?next=%2Fconfiguracoes");
    expect(read.html).not.toContain(account.storeName);

    const save = await visitor.submit(PATH, html, fields);
    expect(save.status).toBe(303);
    expect(save.location).toBe("/login");
    expect(save.html).not.toContain(account.storeName);
    expect(await storeOf(account)).toEqual(before);
  });

  it("shows the problems by field and keeps what was typed", async () => {
    const account = await newAccount();
    const before = await storeOf(account);
    const { browser, html } = await open(account);
    const response = await browser.submit(PATH, html, {
      ...fields,
      pixKeyType: "cpf",
      pixKey: "529.982.247-24",
      deliveryFee: "12.50",
    });

    expect(response.html).toContain("Nada foi salvo.");
    for (const [name, value, message] of [
      ["pixKey", "529.982.247-24", "Informe um CPF válido"],
      ["deliveryFee", "12.50", "Informe um valor de"],
    ] as const) {
      const input = inputOf(response.html, name);
      expect(input).toContain('aria-invalid="true"');
      expect(input).toContain(`aria-describedby="${name}-hint ${name}-error"`);
      expect(input).toContain(`value="${value}"`);
      expect(response.html).toMatch(
        new RegExp(`<p id="${name}-error"[^>]*>${message}`),
      );
    }
    expect(inputOf(response.html, "name")).toContain('value="Loja da Página"');
    expect(await storeOf(account)).toEqual(before);
  });

  it("warns about a newer version and keeps refusing the old one", async () => {
    const account = await newAccount();
    const { browser, html } = await open(account);
    await browser.submit(PATH, html, fields);
    const before = await storeOf(account);

    const old = { ...fields, name: "Versão antiga" };
    const first = await browser.submit(PATH, html, old);
    expect(first.html).toContain("Há uma versão mais nova");
    const second = await browser.submit(PATH, mainOf(first.html), old);
    expect(second.html).toContain("Há uma versão mais nova");
    expect(await storeOf(account)).toEqual(before);
  });

  it("shows the policy as plain text", async () => {
    const account = await newAccount();
    const attack =
      "</textarea><script>alert(1)</script><img src=x onerror=alert(1)>";
    const { browser, html } = await open(account);
    const saved = await browser.submit(PATH, html, {
      ...fields,
      cancellationPolicy: attack,
    });

    expect((await storeOf(account)).cancellationPolicy).toBe(attack);
    for (const page of [saved.html, (await browser.request(PATH)).html]) {
      expect(page).toContain("&lt;/textarea&gt;&lt;script&gt;alert(1)");
      expect(page).not.toContain("<script>alert(1)");
      expect(page).not.toContain("<img src=x");
    }
  });

  it("explains that a user without a store has no access yet", async () => {
    const { html } = await open(await createAccount());

    expect(html).toContain("Seu acesso ainda não está liberado");
    expect(html).not.toContain('name="pixKey"');
  });

  it("keeps the Pix key out of the log and the answer on a failure", async () => {
    const account = await newAccount();
    const { browser, html } = await open(account);
    await whileDatabaseFails(account, async () => {
      const response = await browser.submit(PATH, html, fields);
      expect(response.status).toBe(500);
      expect(response.html).not.toContain(PIX_KEY);
    });

    await vi.waitFor(() => expect(log).toContain("could not be saved"));
    expect(log).not.toContain(PIX_KEY);
  });
});
