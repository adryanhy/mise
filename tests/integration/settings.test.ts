import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- closes the pool of withUserStore
import { getDb } from "@/server/db";
import { getStoreSettings, updateStoreSettings } from "@/server/store/settings";
import { StoreAccessError } from "@/server/with-store";
import {
  Browser,
  createAccount,
  db,
  signedIn,
  startApp,
  stopApp,
  type Account,
} from "./app";

const PATH = "/configuracoes";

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
  return { name: "Loja Nova", updatedAt, ...changes };
}

describe("store settings", () => {
  it("are saved in the store", async () => {
    const account = await newAccount();
    expect(await getStoreSettings(account.userId)).toEqual({
      name: account.storeName,
      updatedAt: expect.any(String),
    });

    const input = await inputFor(account);
    const result = await updateStoreSettings(account.userId, input);

    expect(result.ok).toBe(true);
    expect(await getStoreSettings(account.userId)).toEqual({
      name: "Loja Nova",
      updatedAt: result.ok && result.updatedAt,
    });
    expect((await storeOf(account)).name).toBe("Loja Nova");
  });

  it("fit the limits of the database", async () => {
    const account = await newAccount();
    const input = await inputFor(account, { name: "🎂".repeat(80) });

    expect(await updateStoreSettings(account.userId, input)).toMatchObject({
      ok: true,
    });
  });

  it("are validated again on the server", async () => {
    const account = await newAccount();
    const before = await storeOf(account);
    const result = await updateStoreSettings(
      account.userId,
      await inputFor(account, { name: " " }),
    );

    expect(result).toMatchObject({
      ok: false,
      reason: "INVALID",
      issues: [{ path: ["name"] }],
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
});

describe("settings page", () => {
  const fields = { name: "Loja da Página" };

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

  it("shows the current name", async () => {
    const account = await newAccount();
    const { html } = await open(account);

    expect(inputOf(html, "name")).toContain(`value="${account.storeName}"`);
  });

  it("saves and shows the new name", async () => {
    const account = await newAccount();
    const { browser, html } = await open(account);
    const response = await browser.submit(PATH, html, fields);

    expect(response.status).toBe(200);
    expect(response.html).toContain("Configurações salvas.");
    expect((await storeOf(account)).name).toBe("Loja da Página");
    expect((await browser.request("/")).html).toContain("Loja da Página");
    const again = mainOf((await browser.request(PATH)).html);
    expect(inputOf(again, "name")).toContain('value="Loja da Página"');
  });

  it("ignores another store or user sent by the browser", async () => {
    const [accountA, accountB] = [await newAccount(), await newAccount()];
    const before = await storeOf(accountB);
    const { browser, html } = await open(accountA);
    const forged = { storeId: before.id, userId: accountB.userId };
    const path = `${PATH}?${new URLSearchParams(forged)}`;
    await browser.submit(path, html, { ...fields, ...forged, id: before.id });

    expect((await storeOf(accountA)).name).toBe("Loja da Página");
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

  it("shows the problem in the field and keeps what was typed", async () => {
    const account = await newAccount();
    const before = await storeOf(account);
    const { browser, html } = await open(account);
    const name = "x".repeat(81);
    const response = await browser.submit(PATH, html, { name });

    expect(response.html).toContain("Nada foi salvo.");
    const input = inputOf(response.html, "name");
    expect(input).toContain('aria-invalid="true"');
    expect(input).toContain('aria-describedby="name-error"');
    expect(input).toContain(`value="${name}"`);
    expect(response.html).toMatch(/<p id="name-error"[^>]*>Use até 80/);
    expect(await storeOf(account)).toEqual(before);
  });

  it("warns about a newer version and keeps refusing the old one", async () => {
    const account = await newAccount();
    const { browser, html } = await open(account);
    await browser.submit(PATH, html, fields);
    const before = await storeOf(account);

    const old = { name: "Versão antiga" };
    const first = await browser.submit(PATH, html, old);
    expect(first.html).toContain("Há uma versão mais nova");
    const second = await browser.submit(PATH, mainOf(first.html), old);
    expect(second.html).toContain("Há uma versão mais nova");
    expect(await storeOf(account)).toEqual(before);
  });

  it("shows the name as plain text", async () => {
    const account = await newAccount();
    const attack = "<script>alert(1)</script><img src=x onerror=alert(1)>";
    const { browser, html } = await open(account);
    const saved = await browser.submit(PATH, html, { name: attack });

    expect((await storeOf(account)).name).toBe(attack);
    for (const page of [saved.html, (await browser.request(PATH)).html]) {
      expect(page).toContain("&lt;script&gt;alert(1)");
      expect(page).not.toContain("<script>alert(1)");
      expect(page).not.toContain("<img src=x");
    }
  });

  it("explains that a user without a store has no access yet", async () => {
    const { html } = await open(await createAccount());

    expect(html).toContain("Seu acesso ainda não está liberado");
    expect(html).not.toContain('name="name"');
  });
});
