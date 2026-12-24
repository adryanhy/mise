import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseRole = vi.fn();
vi.mock("@/server/with-store", () => ({ databaseRole }));

const { GET } = await import("./route");

const env = {
  APP_URL: "http://localhost:3000",
  DATABASE_URL: "postgresql://app_runtime:secret-password@127.0.0.1:5432/db",
  SUPABASE_URL: "http://127.0.0.1:25421",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_example",
};

let log: string[];

beforeEach(() => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  databaseRole.mockReset().mockResolvedValue("app_runtime");
  log = [];
  vi.spyOn(console, "error").mockImplementation((line) => log.push(line));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function check() {
  const response = await GET();
  expect(response.headers.get("cache-control")).toBe("no-store");
  return { status: response.status, body: await response.json() };
}

const unavailable = { status: 503, body: { status: "unavailable" } };

describe("GET /api/health", () => {
  it("responds 200 when the database answers as app_runtime", async () => {
    expect(await check()).toEqual({ status: 200, body: { status: "ok" } });
    expect(databaseRole).toHaveBeenCalledOnce();
    expect(log).toEqual([]);
  });

  it("responds 503 without the configuration, before the database", async () => {
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", undefined);

    expect(await check()).toEqual(unavailable);
    expect(databaseRole).not.toHaveBeenCalled();
    expect(log).toEqual(["Health check failed: Error"]);
  });

  it("responds 503 with the database down, and logs only the code", async () => {
    const error = Object.assign(
      new Error(`connect ECONNREFUSED ${env.DATABASE_URL}`),
      { code: "ECONNREFUSED" },
    );
    databaseRole.mockRejectedValue(error);

    expect(await check()).toEqual(unavailable);
    expect(log).toEqual(["Health check failed: ECONNREFUSED"]);
  });

  it("logs the name of an error without a plain code", async () => {
    databaseRole.mockRejectedValue(
      Object.assign(new TypeError("x"), { code: `bad ${env.DATABASE_URL}` }),
    );

    expect(await check()).toEqual(unavailable);
    expect(log).toEqual(["Health check failed: TypeError"]);
  });

  it("responds 503 when another role answers", async () => {
    databaseRole.mockResolvedValue("postgres");

    expect(await check()).toEqual(unavailable);
    expect(log).toEqual(["Health check failed: unexpected_role"]);
  });
});
