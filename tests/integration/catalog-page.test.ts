import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  Browser,
  createAccount,
  db,
  signedIn,
  startApp,
  stopApp,
  type Account,
} from "./app";

const LIST = "/catalogo";
const NEW = "/catalogo/novo";

beforeAll(() => startApp(), 60_000);
afterAll(stopApp);

const newAccount = () => createAccount(`Loja ${randomUUID()}`);

async function storeIdOf({ userId }: Account) {
  const member = await db.storeMember.findUniqueOrThrow({ where: { userId } });
  return member.storeId;
}

/** Everything that the database has in the catalog of the store. */
async function catalogOf(account: Account) {
  return db.product.findMany({
    where: { storeId: await storeIdOf(account) },
    include: { variants: { orderBy: [{ priceCents: "asc" }, { id: "asc" }] } },
    orderBy: { name: "asc" },
  });
}

async function onlyProductOf(account: Account) {
  const products = await catalogOf(account);
  expect(products).toHaveLength(1);
  return products[0]!;
}

/** Puts a product in the store without the screen. */
async function addProduct(
  account: Account,
  fields: { name?: string; allowsDelivery?: boolean; active?: boolean } = {},
) {
  const storeId = await storeIdOf(account);
  const product = await db.product.create({
    data: {
      storeId,
      name: "Bolo",
      leadDays: 2,
      allowsDelivery: false,
      ...fields,
    },
  });
  await db.productVariant.create({
    data: { storeId, productId: product.id, priceCents: 5000 },
  });
  return product;
}

// The header has another form, to sign out.
const mainOf = (html: string) => html.slice(html.indexOf("<main"));
const inputOf = (html: string, id: string) =>
  new RegExp(`<(?:input|textarea)[^>]*id="${id}"[^>]*>`).exec(html)?.[0];
const formWith = (html: string, text: string) =>
  mainOf(html)
    .split("<form")
    .find((form) => form.includes(text)) ?? "";

async function open(browser: Browser, path: string) {
  const { status, html } = await browser.request(path);
  expect(status).toBe(200);
  return mainOf(html);
}

const fields = {
  name: "Bolo de cenoura",
  description: "Com cobertura",
  leadDays: "3",
  allowsDelivery: "on",
  agendaWeight: "2",
  variantId: ["", ""],
  variantName: ["P", "G"],
  variantPrice: ["50", "1.234,56"],
};

describe("catalog page", () => {
  it("guides the user to the first product", async () => {
    const browser = await signedIn(await newAccount());
    const html = await open(browser, LIST);

    expect(html).toContain("Seu catálogo está vazio.");
    expect(html).toContain("Adicione o primeiro produto");
    expect(html).toContain(`href="${NEW}"`);
  });

  it("lists each product with its price and situation", async () => {
    const account = await newAccount();
    const [name, storeId] = ["a".repeat(80), await storeIdOf(account)];
    const product = await addProduct(account, { name, active: false });
    const before = await open(await signedIn(account), LIST);
    expect(before).toContain("R$ 50,00");
    expect(before).toContain("Desativado");
    expect(before).toContain(name);
    expect(before).not.toContain("Seu catálogo está vazio.");

    await db.productVariant.create({
      data: { storeId, productId: product.id, name: "G", priceCents: 4990 },
    });
    expect(await open(await signedIn(account), LIST)).toContain(
      "2 variações, a partir de R$ 49,90",
    );
  });

  it("warns about the delivery only while the store has no fee", async () => {
    const warning =
      "Configure a taxa de entrega. Até lá, o bot oferece só retirada";
    const account = await newAccount();
    const browser = await signedIn(account);
    const setFee = async (deliveryFeeCents: number | null) =>
      db.store.update({
        where: { id: await storeIdOf(account) },
        data: { deliveryFeeCents },
      });

    await addProduct(account, { name: "Retirada" });
    expect(await open(browser, LIST)).not.toContain(warning);

    await addProduct(account, { name: "Entrega", allowsDelivery: true });
    const html = await open(browser, LIST);
    expect(html).toContain(warning);
    expect(html.slice(html.indexOf(warning))).toMatch(
      /^[^<]*<a [^>]*href="\/configuracoes"/,
    );

    // With 0, the delivery is free.
    for (const fee of [0, 1250]) {
      await setFee(fee);
      expect(await open(browser, LIST)).not.toContain(warning);
    }
  });

  it("deactivates and reactivates a product", async () => {
    const account = await newAccount();
    const { id } = await addProduct(account);
    await addProduct(account, { name: "Outro" });
    const browser = await signedIn(account);

    for (const [button, message, active] of [
      ["Desativar Bolo", "Produto desativado.", false],
      ["Reativar Bolo", "Produto reativado.", true],
    ] as const) {
      const html = formWith(await open(browser, LIST), button);
      const response = await browser.submit(LIST, html);

      expect(response.html).toContain(message);
      const products = await catalogOf(account);
      expect(products.map((product) => [product.id === id, product.active]))
        // Only the chosen one changes.
        .toEqual([
          [true, active],
          [false, true],
        ]);
      expect(products[0]?.variants).toMatchObject([
        { active: true, priceCents: 5000 },
      ]);
    }
  });

  it("does not change the situation over a newer version", async () => {
    const account = await newAccount();
    const { id } = await addProduct(account);
    const browser = await signedIn(account);
    const old = formWith(await open(browser, LIST), "Desativar Bolo");
    await db.product.update({ where: { id }, data: { name: "Bolo novo" } });
    const before = await catalogOf(account);

    const response = await browser.submit(LIST, old);
    expect(response.html).toContain("Nada mudou");
    // Ready for a second try.
    expect(response.html).toContain("Desativar Bolo novo");
    expect(await catalogOf(account)).toEqual(before);
  });
});

describe("product form", () => {
  it("explains the weight and starts with 1", async () => {
    const html = await open(await signedIn(await newAccount()), NEW);

    for (const label of [
      "Antecedência (dias)",
      "Aceita entrega",
      "Peso na agenda",
      "Quantas vagas do dia cada unidade deste produto ocupa",
    ]) {
      expect(html).toContain(label);
    }
    expect(inputOf(html, "agendaWeight")).toContain('value="1"');
    expect(inputOf(html, "leadDays")).toContain('value=""');
  });

  it("creates a product and confirms it on the list", async () => {
    const account = await newAccount();
    const browser = await signedIn(account);
    const html = await open(browser, NEW);
    const response = await browser.submit(NEW, html, fields);

    expect(response.status).toBe(303);
    expect(response.location).toBe("/catalogo?salvo=1");
    expect(await open(browser, response.location!)).toContain("Produto salvo.");
    expect(await onlyProductOf(account)).toMatchObject({
      name: "Bolo de cenoura",
      description: "Com cobertura",
      leadDays: 3,
      allowsDelivery: true,
      agendaWeight: 2,
      active: true,
      variants: [
        { name: "P", priceCents: 5000 },
        { name: "G", priceCents: 123456 },
      ],
    });
  });

  it("edits a product, also an inactive one", async () => {
    const account = await newAccount();
    const { id } = await addProduct(account, {
      active: false,
      allowsDelivery: true,
    });
    const variantId = (await onlyProductOf(account)).variants[0]!.id;
    const browser = await signedIn(account);
    const html = await open(browser, `${LIST}/${id}`);
    expect(html).toContain("Este produto está desativado.");
    expect(inputOf(html, "name")).toContain('value="Bolo"');
    expect(inputOf(html, "variant-0-price")).toContain('value="50,00"');
    expect(html).toMatch(/<input type="checkbox"[^>]*checked=""/);

    const response = await browser.submit(`${LIST}/${id}`, html, {
      ...fields,
      // A box that is not checked is not sent.
      allowsDelivery: [],
      variantId: [variantId, ""],
    });
    expect(response.location).toBe("/catalogo?salvo=1");
    expect(await onlyProductOf(account)).toMatchObject({
      id,
      name: "Bolo de cenoura",
      allowsDelivery: false,
      active: false,
      variants: [
        { id: variantId, name: "P", priceCents: 5000, active: true },
        { name: "G", priceCents: 123456, active: true },
      ],
    });
  });

  it("shows each problem in its field and keeps what was typed", async () => {
    const account = await newAccount();
    const browser = await signedIn(account);
    const { html } = await browser.submit(NEW, await open(browser, NEW), {
      ...fields,
      leadDays: "366",
      variantName: ["P", "p"],
      variantPrice: ["0", "abc"],
    });

    expect(html).toContain("Nada foi salvo. Corrija os campos indicados.");
    for (const [id, value, message] of [
      ["leadDays", "366", "Informe de 0 a 365 dias."],
      ["variant-0-price", "0", "Informe um preço"],
      ["variant-1-name", "p", "Já existe uma variação com este nome."],
      ["variant-1-price", "abc", "Informe um preço"],
    ] as const) {
      const input = inputOf(html, id);
      expect(input).toContain('aria-invalid="true"');
      expect(input).toMatch(
        new RegExp(`aria-describedby="[^"]*\\b${id}-error"`),
      );
      expect(input).toContain(`value="${value}"`);
      expect(html).toMatch(new RegExp(`<p id="${id}-error"[^>]*>${message}`));
    }
    for (const [id, value] of [
      ["name", "Bolo de cenoura"],
      ["agendaWeight", "2"],
      ["variant-0-name", "P"],
    ] as const) {
      expect(inputOf(html, id)).toContain(`value="${value}"`);
      expect(inputOf(html, id)).not.toContain('aria-invalid="');
    }
    expect(html).toContain("Com cobertura</textarea>");
    expect(html).toMatch(/<input type="checkbox"[^>]*checked=""/);
    expect(await catalogOf(account)).toEqual([]);
  });

  it("creates one product when the form is sent twice", async () => {
    const account = await newAccount();
    const browser = await signedIn(account);
    const html = await open(browser, NEW);
    const responses = await Promise.all(
      [1, 2].map(() => browser.submit(NEW, html, fields)),
    );

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 303]);
    expect(responses.find(({ status }) => status === 200)?.html).toMatch(
      /<p id="name-error"[^>]*>Já existe um produto com este nome/,
    );
    expect((await onlyProductOf(account)).variants).toHaveLength(2);
  });

  it("accepts 50 variations and refuses 51", async () => {
    const account = await newAccount();
    const browser = await signedIn(account);
    const html = await open(browser, NEW);
    const send = (count: number) => {
      const list = Array.from({ length: count }, (_, index) => `${index + 1}`);
      return browser.submit(NEW, html, {
        ...fields,
        variantId: list.map(() => ""),
        variantName: list,
        variantPrice: list,
      });
    };

    expect((await send(51)).html).toContain(
      "Nada foi salvo. Use até 50 variações por produto.",
    );
    expect(await catalogOf(account)).toEqual([]);
    expect((await send(50)).status).toBe(303);
    expect((await onlyProductOf(account)).variants).toHaveLength(50);
  });

  it("does not save over the version of another tab", async () => {
    const account = await newAccount();
    const { id } = await addProduct(account);
    const path = `${LIST}/${id}`;
    const browser = await signedIn(account);
    const [tabA, tabB] = [await open(browser, path), await open(browser, path)];
    const price = { variantName: "", variantPrice: "60" };
    const variantId = (await onlyProductOf(account)).variants[0]!.id;
    expect(
      await browser.submit(path, tabA, { ...fields, ...price, variantId }),
    ).toMatchObject({ status: 303 });
    const before = await catalogOf(account);

    const { html } = await browser.submit(path, tabB, {
      ...fields,
      ...price,
      variantId,
      name: "Da outra aba",
    });
    expect(html).toContain("Há uma versão mais nova deste produto.");
    expect(html).toContain(`href="${path}"`);
    expect(inputOf(html, "name")).toContain('value="Da outra aba"');
    expect(await catalogOf(account)).toEqual(before);
  });

  it("shows names and descriptions as plain text", async () => {
    const account = await newAccount();
    const browser = await signedIn(account);
    const attack = '"></textarea><script>alert(1)</script>';
    await browser.submit(NEW, await open(browser, NEW), {
      ...fields,
      name: attack,
      description: attack,
      variantName: [attack, "G"],
    });
    const { id, name } = await onlyProductOf(account);

    expect(name).toBe(attack);
    for (const path of [LIST, `${LIST}/${id}`]) {
      const { html } = await browser.request(path);
      expect(html).toContain("&lt;script&gt;alert(1)");
      expect(html).not.toContain("<script>alert(1)");
    }
  });
});

describe("access to the catalog", () => {
  it("neither reads nor saves without a session", async () => {
    const account = await newAccount();
    const { id, name } = await addProduct(account, { name: "Bolo secreto" });
    const browser = await signedIn(account);
    const forms = [
      [NEW, await open(browser, NEW)],
      [`${LIST}/${id}`, await open(browser, `${LIST}/${id}`)],
      [LIST, formWith(await open(browser, LIST), `Desativar ${name}`)],
    ] as const;
    const before = await catalogOf(account);
    // The session ended while the pages were open.
    const visitor = new Browser();

    for (const [path, html] of forms) {
      const read = await visitor.request(path);
      expect(read.status).toBe(307);
      expect(read.location).toBe(`/login?next=${encodeURIComponent(path)}`);
      expect(read.html).not.toContain(name);

      const save = await visitor.submit(
        path,
        html,
        path === LIST ? {} : fields,
      );
      expect(save.status).toBe(303);
      expect(save.location).toBe("/login");
      expect(save.html).not.toContain(name);
    }
    expect(await catalogOf(account)).toEqual(before);
  });

  it("ignores another store or user sent by the browser", async () => {
    const [accountA, accountB] = [await newAccount(), await newAccount()];
    await addProduct(accountB, { name: "Da loja B" });
    const before = await catalogOf(accountB);
    const forged = {
      storeId: await storeIdOf(accountB),
      userId: accountB.userId,
    };
    const browser = await signedIn(accountA);
    const query = new URLSearchParams(forged);
    const path = `${NEW}?${query}`;
    const response = await browser.submit(path, await open(browser, path), {
      ...fields,
      ...forged,
    });

    expect(response.status).toBe(303);
    expect((await onlyProductOf(accountA)).name).toBe("Bolo de cenoura");
    expect(await catalogOf(accountB)).toEqual(before);
    expect(await open(browser, `${LIST}?${query}`)).not.toContain("Da loja B");
  });

  it("does not reach a product of another store", async () => {
    const [accountA, accountB] = [await newAccount(), await newAccount()];
    const own = await addProduct(accountA);
    const other = await addProduct(accountB, { name: "Da loja B" });
    const before = [await catalogOf(accountA), await catalogOf(accountB)];
    const browser = await signedIn(accountA);
    const version = { id: other.id, updatedAt: other.updatedAt.toISOString() };

    for (const id of [other.id, randomUUID(), "x"]) {
      const read = await browser.request(`${LIST}/${id}`);
      expect(read.status).toBe(404);
      expect(read.html).toContain("Produto não encontrado");
      expect(read.html).not.toContain("Da loja B");
    }
    const path = `${LIST}/${own.id}`;
    const save = await browser.submit(path, await open(browser, path), {
      ...fields,
      ...version,
    });
    expect(save.html).toContain("Nada foi salvo. Este produto não existe.");
    expect(save.html).not.toContain("Da loja B");

    const toggle = formWith(await open(browser, LIST), "Desativar Bolo");
    const refused = await browser.submit(LIST, toggle, version);
    expect(refused.html).toContain("Nada mudou");
    expect([await catalogOf(accountA), await catalogOf(accountB)]).toEqual(
      before,
    );
  });

  it("explains that a user without a store has no access yet", async () => {
    const browser = await signedIn(await createAccount());

    for (const path of [LIST, NEW, `${LIST}/${randomUUID()}`]) {
      const html = await open(browser, path);
      expect(html).toContain("Seu acesso ainda não está liberado");
      expect(html).not.toContain("<form");
    }
  });
});
