import { createHmac, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  Browser,
  createAccount,
  log,
  origin,
  password,
  signedIn,
  startApp,
  stopApp,
  stopServer,
  type Account,
} from "./app";
import { startAuthGateway } from "./auth-gateway";

// Which requests of a visitor can reach the Supabase: only the ones sent to the
// exact address of the login.

let gateway: Awaited<ReturnType<typeof startAuthGateway>>;
let account: Account;
/** The session cookie of `account`: its name, value and decoded content. */
let real: { name: string; value: string; session: Browser["session"] };

const PAGES = ["/", "/login", "/configuracoes"];
// The proxy does not run for the first two.
const ANYWHERE = [...PAGES, "/_next/static/nada", "/favicon.ico", "/nada"];

const actions: string[] = Object.keys(
  JSON.parse(
    readFileSync(".next/server/server-reference-manifest.json", "utf8"),
  ).node,
);

beforeAll(async () => {
  gateway = await startAuthGateway();
  account = await createAccount(`Loja ${randomUUID()}`);
  await startApp({ SUPABASE_URL: gateway.url });
  const browser = await signedIn(account);
  const [[name = "", value = ""] = []] = browser.cookies;
  real = { name, value, session: browser.session };
  // Also loads the keys for the proxy, which has its own list.
  expect((await browser.request("/")).status).toBe(200);
}, 60_000);

afterAll(async () => {
  await stopApp();
  await gateway.stop();
});

beforeEach(() => {
  gateway.calls = [];
  gateway.failure = () => undefined;
});

const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);

function withCookies(cookies: Record<string, string>) {
  const browser = new Browser();
  for (const [name, value] of Object.entries(cookies)) {
    browser.cookies.set(name, value);
  }
  return browser;
}

/** Sends the login fields to an action, as a script and as a plain form. */
async function sendToAction(browser: Browser, path: string, action: string) {
  const fields = { email: account.email, password, next: "/" };
  const script = new FormData();
  const plain = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    script.set(`1_${name}`, value);
    plain.set(name, value);
  }
  script.set("0", '[null,"$K1"]');
  plain.set("$ACTION_REF_1", "");
  plain.set("$ACTION_1:0", JSON.stringify({ id: action, bound: "$@1" }));
  plain.set("$ACTION_1:1", "[null]");
  plain.set("$ACTION_KEY", "k1");
  const simple = new FormData();
  for (const [name, value] of plain) {
    if (!name.startsWith("$")) simple.set(name, value);
  }
  simple.set(`$ACTION_ID_${action}`, "");

  const headers = { origin, "next-action": action };
  await browser.request(path, { method: "POST", headers, body: script });
  await browser.request(path, {
    method: "POST",
    headers: { origin },
    body: plain,
  });
  await browser.request(path, {
    method: "POST",
    headers: { origin },
    body: simple,
  });
}

/** The same session as the library keeps it when it is too long for one cookie. */
function inParts({ session }: Browser) {
  const value = `base64-${encode(session)}`;
  const size = Math.ceil(value.length / 3);
  return withCookies({
    [`${real.name}.0`]: value.slice(0, size),
    [`${real.name}.1`]: value.slice(size, 2 * size),
    [`${real.name}.2`]: value.slice(2 * size),
  });
}

/** The panel as the person has it open, with the button to sign out. */
async function openPanel() {
  const browser = await signedIn(account);
  return { browser, html: (await browser.request("/")).html };
}

describe("the login address", () => {
  it("is the only way to send a password", async () => {
    expect(actions.length).toBeGreaterThan(0);
    for (const path of ANYWHERE) {
      for (const action of actions) {
        await sendToAction(new Browser(), path, action);
      }
    }

    expect(gateway.calls).toEqual([]);
  });

  /** Sends the path as it is, which fetch does not do. */
  function sendRaw(path: string) {
    const { port } = new URL(origin);
    return new Promise<number | undefined>((done, fail) => {
      const request = httpRequest(
        {
          host: "localhost",
          port,
          path,
          method: "POST",
          headers: { origin, "content-type": "application/json" },
        },
        (response) => {
          response.resume();
          response.on("end", () => done(response.statusCode));
        },
      );
      request.on("error", fail);
      request.end(JSON.stringify({ email: account.email, password }));
    });
  }

  it.each([
    "/api/auth/LOGIN",
    "/API/auth/login",
    "/api/auth/%6Cogin",
    "/api/%61uth/login",
    "/api%2Fauth%2Flogin",
    "/api/auth/login/",
    "//api/auth/login",
    "/api//auth/login",
    "/api/auth/login//",
    "/api/auth/login%20",
    "/api/auth/login;x",
    "/api/auth/login.rsc",
    "/api/auth/login.json",
  ])("does not work as %s", async (path) => {
    expect([307, 308, 400, 404, 405]).toContain(await sendRaw(path));
    expect(gateway.calls).toEqual([]);
  });

  it("works as it is", async () => {
    expect(await sendRaw("/api/auth/login")).toBe(200);
    expect(gateway.otherCalls).toEqual(["/auth/v1/token?grant_type=password"]);
  });

  it.each([
    ["no origin", 403, { origin: "" }, ""],
    ["the origin null", 403, { origin: "null" }, ""],
    ["another origin", 403, { origin: "https://example.com" }, ""],
    ["a plain form", 400, { "content-type": "text/plain" }, ""],
    ["a big body", 400, {}, " ".repeat(5000)],
  ])("refuses %s", async (_name, status, headers, padding) => {
    const all = new Headers({
      origin,
      "content-type": "application/json",
      ...headers,
    });
    if (!all.get("origin")) all.delete("origin");
    const response = await new Browser().request("/api/auth/login", {
      method: "POST",
      headers: all,
      body: JSON.stringify({ email: account.email, password }) + padding,
    });

    expect(response.status).toBe(status);
    expect(response.cacheControl).toBe("private, no-store");
    expect(gateway.calls).toEqual([]);
  });

  it.each([
    { email: "", password },
    { email: "x".repeat(255), password },
    { email: "a@example.com", password: "" },
    { email: "a@example.com", password: "x".repeat(201) },
    { email: ["a@example.com"], password },
    null,
  ])("refuses fields outside of the limits (%#)", async (login) => {
    const response = await new Browser().request("/api/auth/login", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(login),
    });

    expect(response.status).toBe(400);
    expect(gateway.calls).toEqual([]);
  });

  it.each([429, 500, 503])("answers 503 when it gets %s", async (failure) => {
    gateway.failure = (path) => (path.includes("/token") ? failure : undefined);
    const browser = new Browser();
    const { status, answer, cacheControl } = await browser.signIn(
      account.email,
    );

    expect(status).toBe(503);
    expect(answer).toEqual({ ok: false, reason: "unavailable" });
    expect(cacheControl).toBe("private, no-store");
    expect(browser.cookies.size).toBe(0);
  });

  it("replaces an invented cookie with the new session", async () => {
    const browser = withCookies({
      [real.name]: "abc",
      [`${real.name}.1`]: "x",
    });
    expect((await browser.signIn(account.email)).status).toBe(200);

    expect([...browser.cookies.keys()]).toEqual([real.name]);
    expect((await browser.request("/")).status).toBe(200);
  });
});

describe("an invented session cookie", () => {
  const strangers = generateKeyPairSync("ec", { namedCurve: "P-256" });

  function es256(header: object, claims: object) {
    const content = `${encode(header)}.${encode(claims)}`;
    const key = {
      key: strangers.privateKey,
      dsaEncoding: "ieee-p1363",
    } as const;
    const signature = sign("sha256", Buffer.from(content), key);
    return `${content}.${signature.toString("base64url")}`;
  }

  function cookieOf(access_token: unknown, expired = true) {
    const expires_at = now() + (expired ? -60 : 3600);
    const session = {
      access_token,
      refresh_token: randomUUID(),
      expires_at,
      expires_in: 3600,
      token_type: "bearer",
      user: { id: account.userId },
    };
    return `base64-${encode(session)}`;
  }

  /** Every case as cookies, built when the real session is known. */
  function invented(expired: boolean): Record<string, Record<string, string>> {
    const { name, value, session } = real;
    const [realHeader = "", realClaims = "", realSignature = ""] =
      session.access_token.split(".");
    const { kid } = JSON.parse(Buffer.from(realHeader, "base64url").toString());
    const claims = {
      ...JSON.parse(Buffer.from(realClaims, "base64url").toString()),
      exp: now() + (expired ? -60 : 3600),
    };
    const header = { alg: "ES256", typ: "JWT", kid };
    const hs256 = `${encode({ ...header, alg: "HS256" })}.${encode(claims)}`;
    const mac = createHmac("sha256", "key").update(hs256).digest("base64url");

    const wrong = cookieOf(es256(header, claims), expired);
    const whole = (token: unknown) => ({ [name]: cookieOf(token, expired) });
    const half = Math.floor(value.length / 2);
    return {
      "wrong signature": { [name]: wrong },
      "changed claims": whole(
        `${realHeader}.${encode({ ...claims, role: "x" })}.${realSignature}`,
      ),
      "no signature": whole(`${encode(header)}.${encode(claims)}.`),
      HS256: whole(`${hs256}.${mac}`),
      none: whole(`${encode({ ...header, alg: "none" })}.${encode(claims)}.`),
      "no alg": whole(es256({ kid }, claims)),
      "no kid": whole(es256({ alg: "ES256" }, claims)),
      "unknown kid": whole(es256({ ...header, kid: randomUUID() }, claims)),
      "in parts": {
        [`${name}.0`]: wrong.slice(0, 300),
        [`${name}.1`]: wrong.slice(300),
      },
      "a real part and an invented one": {
        [`${name}.0`]: value.slice(0, half),
        [`${name}.1`]: wrong.slice(half),
      },
      "a whole one together with real parts": {
        [name]: wrong,
        [`${name}.0`]: value.slice(0, half),
        [`${name}.1`]: value.slice(half),
      },
      "only a later part": { [`${name}.1`]: value },
      "without base64": {
        [name]: encodeURIComponent(
          Buffer.from(wrong.slice(7), "base64url").toString(),
        ),
      },
      "text that is not a token": { [name]: "abc" },
      "broken base64": { [name]: "base64-@@@" },
      "a token without parts": whole("abc"),
      "a token that is a number": whole(1),
      "empty claims": whole(es256(header, {})),
      "claims that are not an object": whole(
        `${encode(header)}.${encode(null)}.${realSignature}`,
      ),
      "another project": { "sb-other-auth-token": wrong },
    };
  }

  it.each([true, false])(
    "never reaches the Supabase (expired: %s)",
    async (expired) => {
      for (const [name, cookies] of Object.entries(invented(expired))) {
        for (const path of PAGES) {
          const read = withCookies(cookies);
          const page = await read.request(path);
          const sent = withCookies(cookies);
          await sent.request(path, { method: "POST", headers: { origin } });

          expect(gateway.calls, `${name} at ${path}`).toEqual([]);
          expect(page.status, name).toBe(path === "/login" ? 200 : 307);
          expect(read.cookies.size, name).toBe(0);
          expect(sent.cookies.size, name).toBe(0);
          expect(page.cacheControl, name).toContain("no-store");
        }
      }
    },
    60_000,
  );

  it("never reaches it through an action", async () => {
    for (const cookies of Object.values(invented(true))) {
      await sendToAction(withCookies(cookies), "/", actions[0] ?? "");
    }
    const cookies = invented(true)["wrong signature"] ?? {};
    for (const path of ANYWHERE) {
      for (const action of actions) {
        await sendToAction(withCookies(cookies), path, action);
      }
    }

    expect(gateway.calls).toEqual([]);
  }, 60_000);

  it("never makes the keys load again, even 1,000 times", async () => {
    const claims = { sub: account.userId, exp: now() - 60 };
    for (let batch = 0; batch < 20; batch++) {
      await Promise.all(
        Array.from({ length: 50 }, async () => {
          const header = { alg: "ES256", typ: "JWT", kid: randomUUID() };
          const cookie = cookieOf(es256(header, claims));
          const browser = withCookies({ [real.name]: cookie });
          expect((await browser.request("/")).status).toBe(307);
        }),
      );
    }

    expect(gateway.calls).toEqual([]);
  }, 60_000);
});

describe("a real session", () => {
  it("is renewed only once when it expires", async () => {
    const browser = await signedIn(account);
    browser.session = { ...browser.session, expires_at: now() - 60 };
    gateway.calls = [];

    expect((await browser.request("/")).status).toBe(200);
    expect(gateway.otherCalls).toEqual([
      "/auth/v1/token?grant_type=refresh_token",
      "/auth/v1/user",
    ]);
    expect(gateway.keyCalls).toBe(0);
  });

  it("is accepted in parts", async () => {
    const browser = inParts(await signedIn(account));

    expect((await browser.request("/")).status).toBe(200);
  });

  it.each([false, true])(
    "is refused after it ends (in parts: %s)",
    async (split) => {
      const { browser: whole, html } = await openPanel();
      const browser = split ? inParts(whole) : whole;
      const copy = withCookies(Object.fromEntries(browser.cookies));
      gateway.calls = [];
      const answer = await browser.submit("/", html);

      expect(answer.location).toBe("/login");
      expect(gateway.otherCalls).toEqual(["/auth/v1/logout?scope=local"]);
      expect(browser.cookies.size).toBe(0);
      expect((await copy.request("/")).location).toBe("/login");
      expect((await copy.request("/login")).status).toBe(200);
    },
  );
});

describe("signing out", () => {
  it.each([
    ["whole", false, false],
    ["in parts", true, false],
    ["expired", false, true],
  ])(
    "works without the Supabase (cookie %s)",
    async (_name, split, expired) => {
      const { browser: whole, html } = await openPanel();
      if (expired) {
        whole.session = { ...whole.session, expires_at: now() - 60 };
      }
      const browser = split ? inParts(whole) : whole;
      gateway.calls = [];
      gateway.failure = () => 503;
      const answer = await browser.submit("/", html);

      expect(answer.status).toBe(303);
      expect(answer.location).toBe("/login");
      expect(gateway.otherCalls.length).toBeGreaterThan(0);
      expect(gateway.keyCalls).toBe(0);
      expect(browser.cookies.size).toBe(0);

      gateway.failure = () => undefined;
      expect((await browser.request("/")).location).toBe("/login");
    },
    90_000,
  );

  it("goes to the login without asking the Supabase when there is no cookie", async () => {
    const { html } = await openPanel();
    gateway.calls = [];
    const answer = await new Browser().submit("/", html);

    expect(answer.status).toBe(303);
    expect(answer.location).toBe("/login");
    expect(gateway.calls).toEqual([]);
  });

  it("is not accepted from another site", async () => {
    const { browser, html } = await openPanel();
    const other = { origin: "https://example.com" };
    await browser.submit("/", html, {}, other);

    expect((await browser.request("/")).status).toBe(200);
  });
});

// The last one, because it starts the application again.
describe("without the public keys", () => {
  it("keeps the session in the browser until they come back", async () => {
    const browser = await signedIn(account);
    const before = new Map(browser.cookies);
    const { browser: whole, html } = await openPanel();
    const leaving = [whole, inParts(await signedIn(account))];
    await stopServer();
    gateway.failure = (path) => (path.endsWith("jwks.json") ? 503 : undefined);
    await startApp({ SUPABASE_URL: gateway.url });
    gateway.calls = [];

    const page = await browser.request("/configuracoes");
    expect(page.location).toBe("/login?next=%2Fconfiguracoes");
    const form = await browser.request(page.location ?? "");
    expect(form.status).toBe(200);
    expect(form.html).toContain("Entrar no Mise");
    const login = await browser.signIn(account.email);
    expect(login.status).toBe(503);
    expect(login.answer).toEqual({ ok: false, reason: "unavailable" });
    for (const person of leaving) {
      const answer = await person.submit("/", html);
      expect(answer.status).toBe(303);
      expect(answer.location).toBe("/login");
      expect(person.cookies.size).toBe(0);
    }

    expect(gateway.otherCalls).toEqual([]);
    // One for the proxy and one for the login: the next one waits 1 minute.
    expect(gateway.keyCalls).toBeLessThanOrEqual(2);
    expect(browser.cookies).toEqual(before);

    gateway.failure = () => undefined;
    await new Promise((done) => setTimeout(done, 61_000));
    expect((await browser.request("/configuracoes")).status).toBe(200);
    for (const person of leaving) {
      expect((await person.request("/")).location).toBe("/login");
    }
    expect((await new Browser().signIn(account.email)).status).toBe(200);
  }, 120_000);
});

describe("the log", () => {
  it("has only codes", () => {
    expect(log).toContain("Public keys could not be loaded (Error)");
    expect(log).not.toContain(account.email);
    expect(log).not.toContain(password);
    expect(log).not.toContain(real.session.access_token);
    expect(log).not.toContain(real.session.refresh_token);
  });
});
