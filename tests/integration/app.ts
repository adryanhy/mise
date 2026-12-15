import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer, type AddressInfo } from "node:net";
import { expect, vi } from "vitest";
import { createLocalAdminClient } from "../../prisma/local-admin";
import { createLocalAuthAdmin } from "../../scripts/local-supabase";
import { createStoreUser } from "../../scripts/store-user";

// Runs the built application and talks to it over HTTP, as a browser without
// JavaScript does. Only the login is sent as its script sends it. It needs `npm run build` and `npm run auth:start`.

export type Account = { userId: string; email: string; storeName?: string };

export const password = `pw-${randomUUID()}`;
export const auth = createLocalAuthAdmin().auth;
export const db = createLocalAdminClient();
export let origin: string;
/** Everything that the application wrote to the terminal. */
export let log = "";

const accounts: Account[] = [];
let app: ChildProcess | undefined;

function remember(account: Account) {
  accounts.push(account);
  return account;
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
}

export async function createAccount(storeName?: string): Promise<Account> {
  const email = `${randomUUID()}@example.com`;
  if (storeName) {
    const { userId } = await createStoreUser(auth, db, {
      email,
      password,
      storeName,
    });
    return remember({ userId, email, storeName });
  }
  const { data, error } = await auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  return remember({ userId: data.user.id, email });
}

export async function startApp(env: Record<string, string> = {}) {
  const port = await freePort();
  origin = `http://localhost:${port}`;
  app = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-p", String(port)],
    {
      env: {
        ...process.env,
        NODE_ENV: "production",
        APP_URL: origin,
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  for (const output of [app.stdout, app.stderr]) {
    output?.on("data", (text: Buffer) => (log += text.toString()));
  }
  await vi.waitFor(
    async () => expect((await fetch(`${origin}/api/health`)).ok).toBe(true),
    { timeout: 30_000, interval: 200 },
  );
}

/** Stops only the server, to start it again in another situation. */
export async function stopServer() {
  const stopped = new Promise((done) => app?.once("exit", done));
  app?.kill();
  await stopped;
}

/** Also removes the accounts and the stores that the tests created. */
export async function stopApp() {
  app?.kill();
  for (const { userId } of accounts) {
    const member = await db.storeMember.findUnique({ where: { userId } });
    if (member) {
      const { storeId } = member;
      await db.productVariant.deleteMany({ where: { storeId } });
      await db.product.deleteMany({ where: { storeId } });
      await db.storeMember.delete({ where: { userId } });
      await db.store.delete({ where: { id: storeId } });
    }
    await auth.admin.deleteUser(userId);
  }
  await db.$disconnect();
}

/** A browser profile: keeps cookies and does not follow redirects. */
export class Browser {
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
      const isExpired = attributes.some(
        (item) =>
          item === "Max-Age=0" || item.startsWith("Expires=Thu, 01 Jan 1970"),
      );
      if (isExpired) this.cookies.delete(name);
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

  /** Submits the only form in `html` with its hidden fields. A list repeats a field. */
  async submit(
    path: string,
    html: string,
    fields: Record<string, string | string[]> = {},
    headers: Record<string, string> = { origin },
  ) {
    const body = new FormData();
    for (const [input] of html.matchAll(/<input type="hidden"[^>]*>/g)) {
      const name = /name="([^"]*)"/.exec(input)?.[1];
      const value = /value="([^"]*)"/.exec(input)?.[1] ?? "";
      if (name) body.append(name, value.replaceAll("&quot;", '"'));
    }
    for (const [name, value] of Object.entries(fields)) {
      body.delete(name);
      for (const item of [value].flat()) body.append(name, item);
    }
    return this.request(path, { method: "POST", body, headers });
  }

  async signIn(
    email: string,
    { secret = password, next }: { secret?: string; next?: string } = {},
  ) {
    const { html, ...response } = await this.request("/api/auth/login", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ email, password: secret, next }),
    });
    return { ...response, answer: JSON.parse(html) };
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

export async function signedIn(account: Account) {
  const browser = new Browser();
  const { status } = await browser.signIn(account.email);
  expect(status).toBe(200);
  return browser;
}
