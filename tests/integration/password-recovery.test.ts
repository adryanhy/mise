import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "../../src/generated/prisma/client";
import {
  auth,
  Browser,
  createAccount,
  log,
  origin,
  password,
  signedIn,
  startApp,
  stopApp,
  type Account,
} from "./app";
import { startAuthGateway } from "./auth-gateway";

// Most links come straight from the local Auth server, without an e-mail.

const REQUEST = "/api/auth/recuperar-senha";
const RESET = "/api/auth/nova-senha";
const ROUNDS = 8;
const MAILBOX = "http://127.0.0.1:55424/api/v1";

/** The database of the local Auth server, only to make a link older. */
const authDb = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: "postgresql://postgres:postgres@127.0.0.1:55422/postgres",
  }),
});

let gateway: Awaited<ReturnType<typeof startAuthGateway>>;
/** Every code and password that was sent, to look for them in the log. */
const secrets: string[] = [password];
const emails: string[] = [];

beforeAll(async () => {
  gateway = await startAuthGateway();
  await startApp({ SUPABASE_URL: gateway.url });
}, 60_000);

afterAll(async () => {
  await stopApp();
  await authDb.$disconnect();
  await gateway.stop();
});

beforeEach(() => {
  gateway.calls = [];
  gateway.linkSession = undefined;
  gateway.failure = () => undefined;
  gateway.lostAnswer = () => undefined;
});

async function newAccount(storeName?: string) {
  const account = await createAccount(storeName);
  emails.push(account.email);
  return account;
}

function newPassword() {
  const value = `nova-${randomUUID()}`;
  secrets.push(value);
  return value;
}

/** The code of a new link, without an e-mail. */
async function linkCode({ email }: Account) {
  const { data, error } = await auth.admin.generateLink({
    type: "recovery",
    email,
  });
  if (error) throw error;
  secrets.push(data.properties.hashed_token);
  return data.properties.hashed_token;
}

async function send(
  path: string,
  body: unknown,
  browser = new Browser(),
  headers: Record<string, string> = {},
) {
  const { html, ...response } = await browser.request(path, {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { ...response, answer: JSON.parse(html) };
}

/** Cookies that still hold something, so not the ones being deleted. */
const writtenCookies = (browser: Browser) =>
  browser.setCookies.filter((line) => !/^[^=]+=;/.test(line));

async function countSessions({ userId }: Account) {
  const [row] = await authDb.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count FROM auth.sessions
    WHERE user_id = ${userId}::uuid`;
  return row?.count;
}

const canSignIn = async (account: Account, secret: string) =>
  (await new Browser().signIn(account.email, { secret })).status === 200;

async function messagesTo(email: string): Promise<{ ID: string }[]> {
  const query = encodeURIComponent(`to:"${email}"`);
  const answer = await fetch(`${MAILBOX}/search?query=${query}`);
  return (await answer.json()).messages;
}

/** The answer comes before the Supabase is asked, so wait for the request. */
const recoverCalls = async (count: number) => {
  await expect
    .poll(() => gateway.calls.filter((path) => path.includes("/recover")))
    .toHaveLength(count);
  // The gateway counts the request before the mailbox has the message.
  await new Promise((done) => setTimeout(done, 500));
};

describe("the request", () => {
  it("sends one e-mail per account and always gives the same answer", async () => {
    const first = await newAccount();
    const second = await newAccount();
    const nobody = `${randomUUID()}@example.com`;
    emails.push(nobody);

    const answers = [];
    for (const email of [first, first, second].map((item) => item.email)) {
      answers.push(await send(REQUEST, { email }));
      await recoverCalls(answers.length);
    }
    for (const email of [nobody, nobody]) {
      answers.push(await send(REQUEST, { email }));
      await recoverCalls(answers.length);
    }

    for (const answer of answers) {
      expect(answer).toEqual({
        status: 200,
        cacheControl: "private, no-store",
        location: null,
        answer: { ok: true },
      });
    }
    expect(await messagesTo(first.email)).toHaveLength(1);
    expect(await messagesTo(second.email)).toHaveLength(1);
    expect(await messagesTo(nobody)).toHaveLength(0);
    expect(log).toContain("Password link not sent: over_email_send_rate_limit");
    // The limit of the e-mails does not stop the login.
    expect(await canSignIn(first, password)).toBe(true);
  }, 20_000);

  it("sends a link that changes the password", async () => {
    const account = await newAccount(`Loja ${randomUUID()}`);
    await send(REQUEST, { email: ` ${account.email} ` }, new Browser(), {
      "x-forwarded-host": "example.com",
    });
    await recoverCalls(1);
    const [message] = await messagesTo(account.email);
    const answer = await fetch(`${MAILBOX}/message/${message?.ID}`);
    const { Subject, HTML } = await answer.json();

    expect(Subject).toBe("Crie uma nova senha no Mise");
    const links = [...HTML.matchAll(/href="([^"]*)"/g)].map(([, url]) => url);
    expect(links).toEqual([
      expect.stringMatching(
        /^http:\/\/localhost:3000\/nova-senha#token_hash=\w+$/,
      ),
    ]);
    const tokenHash = links[0].split("token_hash=")[1];
    const secret = newPassword();
    secrets.push(tokenHash);
    expect((await send(RESET, { tokenHash, password: secret })).status).toBe(
      200,
    );
    expect(await canSignIn(account, secret)).toBe(true);
  });

  it("answers before it asks the Supabase", async () => {
    let answered = () => {};
    const wait = new Promise<void>((done) => (answered = done));
    gateway.failure = async () => {
      await wait;
      return 500;
    };
    const email = `${randomUUID()}@example.com`;
    emails.push(email);

    expect((await send(REQUEST, { email })).status).toBe(200);
    answered();
    await recoverCalls(1);
    expect(log).toMatch(/Password link not sent: Auth\w+\n/);
  });
});

describe("both addresses", () => {
  it.each([
    [REQUEST, { email: "a@example.com" }],
    [RESET, { tokenHash: "code", password: "example-password" }],
  ])("%s refuses other sites and other methods", async (path, body) => {
    const other = { origin: "https://example.com" };
    const answer = await send(path, body, new Browser(), other);
    expect(answer.status).toBe(403);
    const plain = { "content-type": "text/plain" };
    expect((await send(path, body, new Browser(), plain)).status).toBe(400);
    const upper = path.toUpperCase().replace("/API/AUTH", "/api/auth");
    expect(
      (await new Browser().request(upper, { method: "POST" })).status,
    ).toBe(404);
    expect(gateway.calls).toEqual([]);
  });

  it.each([
    [REQUEST, {}],
    [REQUEST, { email: " " }],
    [REQUEST, { email: "x".repeat(255) }],
    [REQUEST, { email: ["a@example.com"] }],
    [REQUEST, null],
    [RESET, { password: "example-password" }],
    [RESET, { tokenHash: "", password: "example-password" }],
    [RESET, { tokenHash: "x".repeat(201), password: "example-password" }],
    [RESET, { tokenHash: "code" }],
    [RESET, null],
  ])("%s refuses fields outside of the limits (%#)", async (path, body) => {
    const answer = await send(path, body);

    expect(answer.status).toBe(400);
    expect(answer.answer).toEqual({ ok: false, reason: "invalid_request" });
    expect(gateway.calls).toEqual([]);
  });
});

describe("the pages", () => {
  it.each(["/recuperar-senha", "/nova-senha"])(
    "%s is public and stays out of caches",
    async (path) => {
      const response = await fetch(origin + path, { redirect: "manual" });

      expect(response.status).toBe(200);
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(response.headers.get("cache-control")).toContain("no-store");
      const html = await response.text();
      for (const [, source = ""] of html.matchAll(
        /<script[^>]* src="([^"]*)/g,
      )) {
        expect(source).toMatch(/^\/_next\//);
      }
      expect(gateway.calls).toEqual([]);
    },
  );

  it("shows the way from the login and the result on it", async () => {
    const login = (await new Browser().request("/login")).html;
    const after = (await new Browser().request("/login?senha=alterada")).html;
    const notice =
      "Senha alterada. Entre com a nova senha. Se não conseguir entrar, peça outro link.";

    expect(login).toContain('href="/recuperar-senha"');
    expect(login).not.toContain(notice);
    expect(after).toContain(notice);
  });
});

describe("the change", () => {
  it("ends every session and opens none", async () => {
    const account = await newAccount(`Loja ${randomUUID()}`);
    const elsewhere = await signedIn(account);
    const stale = await signedIn(account);
    stale.session = { ...stale.session, expires_at: 1 };
    const here = new Browser();
    const tokenHash = await linkCode(account);
    gateway.calls = [];

    // A password outside of the rules does not use the code.
    for (const wrong of ["a".repeat(11), "á".repeat(37)]) {
      const refused = await send(RESET, { tokenHash, password: wrong });
      expect(refused.status).toBe(400);
    }
    // Opening the link does not use it either.
    for (const visitor of [here, new Browser()]) {
      expect((await visitor.request("/nova-senha")).status).toBe(200);
    }
    expect(gateway.calls).toEqual([]);

    const secret = newPassword();
    const changed = await send(RESET, { tokenHash, password: secret }, here);
    expect(changed).toMatchObject({
      status: 200,
      cacheControl: "private, no-store",
      answer: { ok: true },
    });
    expect(writtenCookies(here)).toEqual([]);
    expect(gateway.calls).toEqual([
      "/auth/v1/verify",
      "/auth/v1/user",
      "/auth/v1/logout?scope=global",
    ]);

    expect(await canSignIn(account, password)).toBe(false);
    expect(await canSignIn(account, secret)).toBe(true);
    expect((await elsewhere.request("/")).location).toBe("/login");
    expect((await stale.request("/")).location).toBe("/login");
    const { access_token = "", refresh_token = "" } = gateway.linkSession ?? {};
    secrets.push(access_token, refresh_token);
    expect((await auth.getUser(access_token)).data.user).toBeNull();
    const renewed = await auth.refreshSession({ refresh_token });
    expect(renewed.error?.code).toBe("refresh_token_not_found");

    const again = await send(RESET, { tokenHash, password: newPassword() });
    expect(again.status).toBe(400);
    expect(again.answer).toEqual({ ok: false, reason: "invalid_link" });
    expect(await canSignIn(account, secret)).toBe(true);
  }, 20_000);

  it("leaves one password and no session after two at the same time", async () => {
    // The order of the steps changes from one round to another.
    for (let round = 0; round < ROUNDS; round++) {
      const account = await newAccount();
      const elsewhere = await signedIn(account);
      const tokenHash = await linkCode(account);
      const wanted = [newPassword(), newPassword()];
      gateway.calls = [];
      await Promise.all(
        wanted.map(async (secret) => {
          const browser = new Browser();
          await send(RESET, { tokenHash, password: secret }, browser);
          expect(writtenCookies(browser)).toEqual([]);
        }),
      );

      const order = gateway.calls.join(" ");
      expect(await countSessions(account), order).toBe(0);
      expect((await elsewhere.request("/")).location, order).toBe("/login");
      const third = await send(RESET, { tokenHash, password: newPassword() });
      expect(third.answer.reason, order).toBe("invalid_link");
      expect(await canSignIn(account, password), order).toBe(false);
      const working = [];
      for (const secret of wanted) {
        if (await canSignIn(account, secret)) working.push(secret);
      }
      expect(working, order).toHaveLength(1);
    }
  }, 120_000);

  it.each([false, true])(
    "signs another account out of this browser (expired: %s)",
    async (expired) => {
      const account = await newAccount();
      const other = await newAccount();
      const browser = await signedIn(other);
      if (expired) browser.session = { ...browser.session, expires_at: 1 };
      const secret = newPassword();
      const tokenHash = await linkCode(account);

      const changed = await send(
        RESET,
        { tokenHash, password: secret },
        browser,
      );
      expect(changed.status).toBe(200);
      expect(browser.cookies.size).toBe(0);
      expect(await canSignIn(account, secret)).toBe(true);
      expect(await canSignIn(other, password)).toBe(true);
    },
  );

  it("accepts a link for 30 minutes", async () => {
    const account = await newAccount();
    const tokenHash = await linkCode(account);
    const makeOlder = (minutes: number) =>
      authDb.$executeRaw`
        UPDATE auth.users
        SET recovery_sent_at = now() - ${minutes} * interval '1 minute'
        WHERE id = ${account.userId}::uuid`;

    expect(await makeOlder(31)).toBe(1);
    const late = await send(RESET, { tokenHash, password: newPassword() });
    expect(late.status).toBe(400);
    expect(late.answer.reason).toBe("invalid_link");
    expect(await canSignIn(account, password)).toBe(true);

    await makeOlder(29);
    const secret = newPassword();
    const inTime = await send(RESET, { tokenHash, password: secret });
    expect(inTime.status).toBe(200);
  });

  it("accepts only the last link", async () => {
    const account = await newAccount();
    const first = await linkCode(account);
    const second = await linkCode(account);

    const old = await send(RESET, {
      tokenHash: first,
      password: newPassword(),
    });
    expect(old.answer.reason).toBe("invalid_link");
    const last = await send(RESET, {
      tokenHash: second,
      password: newPassword(),
    });
    expect(last.status).toBe(200);
  });

  it("explains that the password is the same", async () => {
    const account = await newAccount();
    const tokenHash = await linkCode(account);
    const answer = await send(RESET, { tokenHash, password });

    expect(answer.status).toBe(409);
    expect(answer.answer.reason).toBe("same_password");
    expect(await canSignIn(account, password)).toBe(true);
  });
});

describe("a failure", () => {
  /** Fails the first `times` requests to a path. */
  function fail(part: string, times: number, status = 500) {
    let left = times;
    gateway.failure = (path) =>
      path.includes(part) && left-- > 0 ? status : undefined;
  }

  async function reset() {
    const account = await newAccount();
    const browser = new Browser();
    const body = {
      tokenHash: await linkCode(account),
      password: newPassword(),
    };
    const answer = await send(RESET, body, browser);
    expect(writtenCookies(browser)).toEqual([]);
    return { account, body, answer };
  }

  it.each([429, 500])(
    "while checking the link keeps it (%s)",
    async (status) => {
      fail("/verify", 1, status);
      const { account, body, answer } = await reset();

      expect(answer.status).toBe(503);
      expect(answer.answer.reason).toBe("unavailable");
      expect(await canSignIn(account, password)).toBe(true);
      expect((await send(RESET, body)).status).toBe(200);
    },
  );

  describe.each([
    {
      name: "the password is the same",
      samePassword: true,
      simulate: () => {},
      reason: "same_password",
      status: 409,
      changed: false,
    },
    {
      name: "the password does not change",
      samePassword: false,
      simulate: () => fail("/user", 1),
      reason: "not_changed",
      status: 503,
      changed: false,
    },
    {
      name: "the password changes but the answer is lost",
      samePassword: false,
      simulate: () => {
        gateway.lostAnswer = (path) =>
          path.includes("/user") ? 500 : undefined;
      },
      reason: "not_changed",
      status: 503,
      changed: true,
    },
  ])("when $name", (item) => {
    /** Uses a link while the account is open in another browser. */
    async function attempt(failedLogouts: number) {
      const account = await newAccount();
      const elsewhere = await signedIn(account);
      const tokenHash = await linkCode(account);
      const secret = item.samePassword ? password : newPassword();
      item.simulate();
      const { failure } = gateway;
      let left = failedLogouts;
      gateway.failure = (path) =>
        path.includes("/logout") && left-- > 0 ? 500 : failure(path);
      gateway.calls = [];
      const logBefore = log.length;

      const browser = new Browser();
      const answer = await send(
        RESET,
        { tokenHash, password: secret },
        browser,
      );
      // The check of a session asks for the same path.
      gateway.lostAnswer = () => undefined;

      expect(answer.status).toBe(item.status);
      expect(answer.answer).toEqual({ ok: false, reason: item.reason });
      expect(writtenCookies(browser)).toEqual([]);
      expect(gateway.otherCalls).toEqual([
        "/auth/v1/verify",
        "/auth/v1/user",
        ...Array(Math.min(failedLogouts + 1, 2)).fill(
          "/auth/v1/logout?scope=global",
        ),
      ]);
      const newLog = log.slice(logBefore);
      if (item.reason === "not_changed") {
        expect(newLog).toMatch(/Password change not confirmed: Auth\w+\n/);
      }
      return { account, elsewhere, secret, newLog };
    }

    it.each([0, 1])(
      "ends every session of the account (%i failed tries)",
      async (failedLogouts) => {
        const { account, elsewhere, secret, newLog } =
          await attempt(failedLogouts);

        expect(newLog).not.toContain("password_reset_sessions_not_ended");
        expect(await countSessions(account)).toBe(0);
        expect((await elsewhere.request("/")).location).toBe("/login");
        expect(await canSignIn(account, secret)).toBe(
          item.samePassword || item.changed,
        );
        if (!item.samePassword) {
          expect(await canSignIn(account, password)).toBe(!item.changed);
        }
      },
    );

    it("keeps the answer when the sessions do not end", async () => {
      const { newLog } = await attempt(2);

      expect(newLog).toMatch(/password_reset_sessions_not_ended: Auth\w+\n/);
    });
  });

  it("while ending the sessions is tried again", async () => {
    fail("/logout", 1);
    const { answer } = await reset();

    expect(answer.status).toBe(200);
    expect(
      gateway.calls.filter((path) => path.endsWith("scope=global")),
    ).toHaveLength(2);
  });

  it.each([403, 500])(
    "twice while ending the sessions is never a success (%s)",
    async (status) => {
      fail("/logout", 2, status);
      const { account, body, answer } = await reset();

      expect(answer.status).toBe(503);
      expect(answer.answer).toEqual({
        ok: false,
        reason: "sessions_not_ended",
      });
      expect(log).toMatch(/password_reset_sessions_not_ended: Auth\w+\n/);
      expect(await canSignIn(account, body.password)).toBe(true);
    },
  );
});

describe("the log", () => {
  it("has no password, code, token or e-mail", () => {
    expect(secrets.length).toBeGreaterThan(20);
    for (const secret of [...secrets, ...emails]) {
      expect(secret).not.toBe("");
      expect(log).not.toContain(secret);
    }
  });
});
