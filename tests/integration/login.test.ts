import { spawn, type ChildProcess } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createServer, type AddressInfo } from "node:net";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createLocalAdminClient } from "../../prisma/local-admin";
import { createLocalAuthAdmin } from "../../scripts/local-supabase";
import { createStoreUser } from "../../scripts/store-user";

// These tests talk to the built application over HTTP, as a browser without
// JavaScript does. They need `npm run build` and `npm run auth:start`.

const NO_ACCESS = "Seu acesso ainda não está liberado";
const WRONG = "E-mail ou senha incorretos";
const password = `pw-${randomUUID()}`;

type Account = { userId: string; email: string; storeName?: string };

const auth = createLocalAuthAdmin().auth;
let db: PrismaClient;
let app: ChildProcess;
let origin: string;
let accountA: Account;
let accountB: Account;
let accountWithoutStore: Account;

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
}

async function createAccount(storeName?: string): Promise<Account> {
  const email = `${randomUUID()}@example.com`;
  if (storeName) {
    const { userId } = await createStoreUser(auth, db, {
      email,
      password,
      storeName,
    });
    return { userId, email, storeName };
  }
  const { data, error } = await auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  return { userId: data.user.id, email };
}

beforeAll(async () => {
  db = createLocalAdminClient();
  accountA = await createAccount(`Loja A ${randomUUID()}`);
  accountB = await createAccount(`Loja B ${randomUUID()}`);
  accountWithoutStore = await createAccount();

  const port = await freePort();
  origin = `http://localhost:${port}`;
  app = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-p", String(port)],
    { env: { ...process.env, NODE_ENV: "production" }, stdio: "ignore" },
  );
  await vi.waitFor(
    async () => expect((await fetch(`${origin}/api/health`)).ok).toBe(true),
    { timeout: 30_000, interval: 200 },
  );
}, 60_000);

afterAll(async () => {
  app?.kill();
  for (const account of [accountA, accountB, accountWithoutStore]) {
    if (!account) continue;
    const { userId } = account;
    const member = await db.storeMember.findUnique({ where: { userId } });
    if (member) {
      await db.storeMember.delete({ where: { userId } });
      await db.store.delete({ where: { id: member.storeId } });
    }
    await auth.admin.deleteUser(userId);
  }
  await db.$disconnect();
});

/** A browser profile: keeps cookies and does not follow redirects. */
class Browser {
  readonly cookies = new Map<string, string>();
  setCookies: string[] = [];

  async request(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set(
      "cookie",
      [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    );
    const response = await fetch(origin + path, {
      ...init,
      headers,
      redirect: "manual",
    });
    this.setCookies = response.headers.getSetCookie();
    for (const line of this.setCookies) {
      const [pair = "", ...attributes] = line.split("; ");
      const name = pair.slice(0, pair.indexOf("="));
      if (attributes.includes("Max-Age=0")) this.cookies.delete(name);
      else this.cookies.set(name, pair.slice(name.length + 1));
    }
    const location = response.headers.get("location");
    return {
      status: response.status,
      cacheControl: response.headers.get("cache-control"),
      location: location && location.replace(origin, ""),
      html: (await response.text()).replaceAll("<!-- -->", ""),
    };
  }

  /** Submits the only form of a page with its hidden fields. */
  async submit(
    path: string,
    html: string,
    fields: Record<string, string> = {},
    headers: Record<string, string> = { origin },
  ) {
    const body = new FormData();
    for (const [input] of html.matchAll(/<input type="hidden"[^>]*>/g)) {
      const name = /name="([^"]*)"/.exec(input)?.[1];
      const value = /value="([^"]*)"/.exec(input)?.[1] ?? "";
      if (name) body.set(name, value.replaceAll("&quot;", '"'));
    }
    for (const [name, value] of Object.entries(fields)) body.set(name, value);
    return this.request(path, { method: "POST", body, headers });
  }

  async signIn(
    email: string,
    { path = "/login", secret = password, fields = {} } = {},
  ) {
    const { html } = await this.request(path);
    return this.submit(path, html, { email, password: secret, ...fields });
  }

  get session(): Session {
    const name = this.sessionName;
    const encoded = [...this.cookies]
      .filter(([key]) => key.replace(/\.\d+$/, "") === name)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, value]) => value)
      .join("")
      .replace("base64-", "");
    return JSON.parse(Buffer.from(encoded, "base64url").toString());
  }

  /** Replaces the cookie, as anyone can do in their own browser. */
  set session(value: Session) {
    const name = this.sessionName;
    this.cookies.clear();
    const encoded = Buffer.from(JSON.stringify(value)).toString("base64url");
    this.cookies.set(name, `base64-${encoded}`);
  }

  private get sessionName() {
    const name = [...this.cookies.keys()].find((key) => key.startsWith("sb-"));
    if (!name) throw new Error("No session cookie");
    return name.replace(/\.\d+$/, "");
  }
}

type Session = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  user: { id: string };
};

async function signedIn(account: Account) {
  const browser = new Browser();
  const { status } = await browser.signIn(account.email);
  expect(status).toBe(303);
  return browser;
}

const now = () => Math.floor(Date.now() / 1000);
const encode = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const claimsOf = (token: string) =>
  JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());

// Well-known default of every local Supabase. It signs nothing outside of it.
const LOCAL_JWT_SECRET =
  "super-secret-jwt-token-with-at-least-32-characters-long";

function signLocally(claims: object, secret = LOCAL_JWT_SECRET) {
  const content = `${encode({ alg: "HS256", typ: "JWT" })}.${encode(claims)}`;
  const signature = createHmac("sha256", secret).update(content);
  return `${content}.${signature.digest("base64url")}`;
}

describe("without a login", () => {
  it.each([
    ["/", "/login"],
    ["/pedidos?dia=1", "/login?next=%2Fpedidos%3Fdia%3D1"],
  ])("%s redirects to %s", async (path, expected) => {
    const { status, location, html } = await new Browser().request(path);

    expect(status).toBe(307);
    expect(location).toBe(expected);
    expect(html).not.toContain("Loja");
  });

  it("keeps the login page and the health check public", async () => {
    expect((await new Browser().request("/login")).status).toBe(200);
    expect((await new Browser().request("/api/health")).status).toBe(200);
  });
});

describe("security headers", () => {
  it.each([
    ["/login", 200],
    ["/", 307],
    ["/api/health", 200],
    ["/favicon.ico", 404],
  ])("no site can put %s in a frame", async (path, status) => {
    const response = await fetch(origin + path, { redirect: "manual" });

    expect(response.status).toBe(status);
    expect(response.headers.get("content-security-policy")).toBe(
      "frame-ancestors 'none'",
    );
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });
});

describe("login", () => {
  it.each(["A", "B"])("shows only the own store to user %s", async (which) => {
    const [own, other] =
      which === "A" ? [accountA, accountB] : [accountB, accountA];
    const browser = await signedIn(own);
    const { status, html, cacheControl } = await browser.request("/");

    expect(status).toBe(200);
    expect(html).toContain(own.storeName);
    expect(html).not.toContain(other.storeName);
    expect(cacheControl).toContain("no-store");
  });

  it("ignores a store or a user chosen by the browser", async () => {
    const browser = await signedIn(accountA);
    const { userId } = accountB;
    const { storeId } = await db.storeMember.findUniqueOrThrow({
      where: { userId },
    });
    const { html } = await browser.request(
      `/?storeId=${storeId}&userId=${userId}`,
      { headers: { "x-store-id": storeId, "x-user-id": userId } },
    );

    expect(html).toContain(accountA.storeName);
    expect(html).not.toContain(accountB.storeName);
  });

  it("explains that a user without a store has no access yet", async () => {
    const browser = await signedIn(accountWithoutStore);
    const { status, html } = await browser.request("/");

    expect(status).toBe(200);
    expect(html).toContain(NO_ACCESS);
    expect(html).toContain("Sair");
    expect(html).not.toContain("Você está na loja");
  });

  it("gives the same answer to a wrong password and an unknown account", async () => {
    const attempts = [
      { email: accountA.email, secret: "wrong-password" },
      { email: "nobody@example.com", secret: password },
      { email: "not-an-email", secret: password },
      { email: accountA.email, secret: "" },
    ];
    for (const { email, secret } of attempts) {
      const browser = new Browser();
      const { status, html } = await browser.signIn(email, { secret });

      expect(status).toBe(200);
      expect(html).toContain(WRONG);
      expect(html).not.toContain(password);
      expect(browser.cookies.size).toBe(0);
    }
  });

  it.each([
    ["/pedidos?dia=1", "/pedidos?dia=1"],
    ["https://example.com", "/"],
    ["//example.com", "/"],
    ["/\\example.com", "/"],
  ])("after it, next=%s goes to %s", async (next, expected) => {
    const path = `/login?next=${encodeURIComponent(next)}`;
    const fromPage = await new Browser().signIn(accountA.email, { path });
    // The form field can be changed too.
    const fromField = await new Browser().signIn(accountA.email, {
      fields: { next },
    });

    expect(fromPage.location).toBe(expected);
    expect(fromField.location).toBe(expected);
  });

  it("refuses a form sent by another site", async () => {
    const browser = new Browser();
    const { html } = await browser.request("/login");
    const response = await browser.submit(
      "/login",
      html,
      { email: accountA.email, password },
      { origin: "https://example.com" },
    );

    expect(response.status).toBe(500);
    expect(browser.cookies.size).toBe(0);
  });

  it("sends session cookies that scripts and plain HTTP cannot read", async () => {
    const browser = await signedIn(accountA);

    expect(browser.setCookies.length).toBeGreaterThan(0);
    for (const cookie of browser.setCookies) {
      expect(cookie).toMatch(/^sb-/);
      expect(cookie).toMatch(/; Secure/);
      expect(cookie).toMatch(/; HttpOnly/);
      expect(cookie).toMatch(/; SameSite=lax/i);
      expect(cookie).not.toMatch(/; Domain/i);
    }
  });
});

describe("forged and expired sessions", () => {
  async function expectLogin(browser: Browser) {
    const { status, location, html } = await browser.request("/");
    expect([303, 307]).toContain(status);
    expect(location).toBe("/login");
    expect(html).not.toContain("Você está na loja");
  }

  it("refuses a token with changed claims", async () => {
    const browser = await signedIn(accountA);
    const { session } = browser;
    const [header, , signature] = session.access_token.split(".");
    const claims = { ...claimsOf(session.access_token), sub: accountB.userId };
    browser.session = {
      ...session,
      access_token: `${header}.${encode(claims)}.${signature}`,
      user: { id: accountB.userId },
    };

    await expectLogin(browser);
  });

  it("refuses an unsigned token and one signed with another key", async () => {
    const browser = await signedIn(accountA);
    const { session } = browser;
    const claims = claimsOf(session.access_token);
    const unsigned = `${encode({ alg: "none", typ: "JWT" })}.${encode(claims)}.`;

    for (const access_token of [unsigned, signLocally(claims, "other-key")]) {
      browser.session = { ...session, access_token };
      await expectLogin(browser);
    }
  });

  it("ignores the user that the cookie claims to be", async () => {
    const browser = await signedIn(accountA);
    browser.session = { ...browser.session, user: { id: accountB.userId } };
    const { html } = await browser.request("/");

    expect(html).toContain(accountA.storeName);
    expect(html).not.toContain(accountB.storeName);
  });

  it("refuses an expired token with a valid signature", async () => {
    const browser = await signedIn(accountA);
    const { session } = browser;
    const claims = claimsOf(session.access_token);
    const withExpiry = (exp: number) => ({
      ...session,
      access_token: signLocally({ ...claims, exp }),
      refresh_token: "unknown",
      // The cookie lies about the expiry, so that no refresh is attempted.
      expires_at: now() + 3600,
    });

    // The same token is accepted before it expires.
    browser.session = withExpiry(now() + 3600);
    expect((await browser.request("/")).html).toContain(accountA.storeName);

    browser.session = withExpiry(now() - 60);
    await expectLogin(browser);
  });

  it("refuses an expired session that cannot be renewed", async () => {
    const browser = await signedIn(accountA);
    browser.session = {
      ...browser.session,
      refresh_token: "unknown",
      expires_at: now() - 60,
    };

    await expectLogin(browser);
    expect(browser.cookies.size).toBe(0);
  });

  it("renews an expired session during the use", async () => {
    const browser = await signedIn(accountA);
    const before = browser.session;
    browser.session = { ...before, expires_at: now() - 60 };
    const { status, html, cacheControl } = await browser.request("/");

    expect(status).toBe(200);
    expect(html).toContain(accountA.storeName);
    expect(cacheControl).toContain("no-store");
    expect(browser.setCookies.join()).toMatch(/Secure; HttpOnly/);
    expect(browser.session.refresh_token).not.toBe(before.refresh_token);
    expect(browser.session.expires_at).toBeGreaterThan(now());
    expect((await browser.request("/")).status).toBe(200);
  });
});

describe("sign-out", () => {
  it("clears the cookies and ends the session on the server", async () => {
    const browser = await signedIn(accountA);
    const copied = new Browser();
    for (const [name, value] of browser.cookies)
      copied.cookies.set(name, value);
    const { html } = await browser.request("/");
    const { status, location } = await browser.submit("/", html);

    expect(status).toBe(303);
    expect(location).toBe("/login");
    expect(browser.cookies.size).toBe(0);
    expect((await browser.request("/")).location).toBe("/login");

    // The token did not expire yet, but a copy of it is worth nothing.
    expect(copied.session.expires_at).toBeGreaterThan(now());
    expect((await copied.request("/")).location).toBe("/login");
    // And the login page opens instead of sending the visitor back.
    expect((await copied.request("/login")).status).toBe(200);
  });

  it("in one tab sends an action from another tab to the login", async () => {
    const browser = await signedIn(accountA);
    const otherTab = (await browser.request("/")).html;
    await browser.submit("/", otherTab);
    const { status, location } = await browser.submit("/", otherTab);

    expect(status).toBe(303);
    expect(location).toBe("/login");
  });

  it("keeps the sessions of other devices", async () => {
    const phone = await signedIn(accountA);
    const computer = await signedIn(accountA);
    await phone.submit("/", (await phone.request("/")).html);

    expect((await computer.request("/")).status).toBe(200);
  });
});

describe("accounts", () => {
  it("cannot be created through the Supabase API", async () => {
    const { SUPABASE_URL = "", SUPABASE_PUBLISHABLE_KEY = "" } = process.env;
    const visitor = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false },
    }).auth;
    const email = `${randomUUID()}@example.com`;

    const signUp = await visitor.signUp({ email, password });
    const otp = await visitor.signInWithOtp({ email });
    const anonymous = await visitor.signInAnonymously();
    const admin = await visitor.admin.createUser({ email, password });

    expect(signUp.error?.code).toBe("signup_disabled");
    expect(otp.error?.code).toBe("signup_disabled");
    expect(anonymous.error?.code).toBe("anonymous_provider_disabled");
    expect(admin.error?.code).toBe("not_admin");
  });

  it("are removed when the store cannot be created", async () => {
    const broken = createLocalAdminClient();
    vi.spyOn(broken.store, "create").mockRejectedValue(new Error("no store"));
    const deleteUser = vi.spyOn(auth.admin, "deleteUser");
    const email = `${randomUUID()}@example.com`;

    try {
      await expect(
        createStoreUser(auth, broken, { email, password, storeName: "Loja" }),
      ).rejects.toThrow("The user was removed");
      const userId = deleteUser.mock.calls[0]?.[0] ?? "";
      expect((await auth.admin.getUserById(userId)).error?.status).toBe(404);
    } finally {
      vi.restoreAllMocks();
      await broken.$disconnect();
    }
  });

  it.each([
    { email: "not-an-email", storeName: "Loja", password },
    { email: "a@example.com", storeName: " ", password },
    { email: "a@example.com", storeName: "x".repeat(81), password },
    { email: "a@example.com", storeName: "Loja", password: "short" },
    { email: "a@example.com", storeName: "Loja", password: "é".repeat(37) },
  ])("are refused with invalid data (%#)", async (input) => {
    const createUser = vi.spyOn(auth.admin, "createUser");
    try {
      await expect(createStoreUser(auth, db, input)).rejects.toThrow();
      expect(createUser).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });
});
