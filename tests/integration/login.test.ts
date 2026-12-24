import { createHmac, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createLocalAdminClient } from "../../prisma/local-admin";
import { createStoreUser } from "../../scripts/store-user";
import {
  auth,
  Browser,
  createAccount,
  db,
  origin,
  password,
  signedIn,
  startApp,
  stopApp,
  type Account,
} from "./app";

const NO_ACCESS = "Seu acesso ainda não está liberado";

let accountA: Account;
let accountB: Account;
let accountWithoutStore: Account;

beforeAll(async () => {
  accountA = await createAccount(`Loja A ${randomUUID()}`);
  accountB = await createAccount(`Loja B ${randomUUID()}`);
  accountWithoutStore = await createAccount();
  await startApp();
}, 60_000);

afterAll(stopApp);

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

it("the login form never puts the password in an address", async () => {
  const { html } = await new Browser().request("/login?next=/configuracoes");

  expect(html).toMatch(/<form[^>]* method="post"/);
  expect(html).toMatch(/<form[^>]* action="\/api\/auth\/login"/);
  // The script of the page enables it.
  expect(html).toMatch(/<button[^>]* disabled=""/);
});

describe("security headers", () => {
  it.each([
    ["/login", 200],
    ["/", 307],
    ["/api/health", 200],
    ["/favicon.ico", 404],
  ])("%s has the security headers", async (path, status) => {
    const response = await fetch(origin + path, { redirect: "manual" });

    expect(response.status).toBe(status);
    expect(response.headers.get("content-security-policy")).toBe(
      "frame-ancestors 'none'",
    );
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(response.headers.get("permissions-policy")).toBe(
      "camera=(), microphone=(), geolocation=()",
    );
    expect(response.headers.get("x-powered-by")).toBeNull();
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

  it.each(["/", "/conversas", "/clinica"])(
    "opens %s only with a store",
    async (path) => {
      const withStore = await signedIn(accountA);
      const { status, html } = await withStore.request(path);
      expect(status).toBe(200);
      expect(html).toContain(accountA.storeName);
      expect(html).toContain('aria-current="page"');

      const withoutStore = await signedIn(accountWithoutStore);
      const refused = (await withoutStore.request(path)).html;
      expect(refused).toContain(NO_ACCESS);
      expect(refused).not.toContain("aria-current");
    },
  );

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
    expect(html).not.toContain("Em construção");
  });

  it("gives the same answer to a wrong password and an unknown account", async () => {
    const attempts = [
      { email: accountA.email, secret: "wrong-password" },
      { email: "nobody@example.com", secret: password },
      { email: "not-an-email", secret: password },
    ];
    for (const { email, secret } of attempts) {
      const browser = new Browser();
      const { status, answer } = await browser.signIn(email, { secret });

      expect(status).toBe(401);
      expect(answer).toEqual({ ok: false, reason: "invalid_credentials" });
      expect(browser.cookies.size).toBe(0);
    }
  });

  it.each([
    ["/pedidos?dia=1", "/pedidos?dia=1"],
    ["https://example.com", "/"],
    ["//example.com", "/"],
    ["/\\example.com", "/"],
  ])("after it, next=%s goes to %s", async (next, expected) => {
    const browser = new Browser();
    const { answer, cacheControl } = await browser.signIn(accountA.email, {
      next,
    });

    expect(answer).toEqual({ ok: true, redirectTo: expected });
    expect(cacheControl).toBe("private, no-store");
    // Someone who is signed in does not see the form again.
    const page = `/login?next=${encodeURIComponent(next)}`;
    expect((await browser.request(page)).location).toBe(expected);
  });

  it("goes to the home page without a next", async () => {
    const { answer } = await new Browser().signIn(accountA.email);

    expect(answer).toEqual({ ok: true, redirectTo: "/" });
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
    expect(html).not.toContain("Em construção");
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
      const forger = await signedIn(accountA);
      forger.session = { ...session, access_token };
      await expectLogin(forger);
    }
  });

  it("ignores the user that the cookie claims to be", async () => {
    const browser = await signedIn(accountA);
    browser.session = { ...browser.session, user: { id: accountB.userId } };
    const { html } = await browser.request("/");

    expect(html).toContain(accountA.storeName);
    expect(html).not.toContain(accountB.storeName);
  });

  it("refuses a token signed with the old shared secret", async () => {
    const browser = await signedIn(accountA);
    const { session } = browser;
    const claims = claimsOf(session.access_token);
    browser.session = { ...session, access_token: signLocally(claims) };

    await expectLogin(browser);
    expect(browser.cookies.size).toBe(0);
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
