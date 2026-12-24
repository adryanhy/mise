import { describe, expect, it } from "vitest";
import { getEnv } from "./env";

const valid = {
  APP_URL: "http://localhost:3000",
  DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/db",
  SUPABASE_URL: "http://127.0.0.1:55421",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_example",
};

function source(values: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return { NODE_ENV: "test", ...valid, ...values };
}

function errorOf(values: Record<string, string>): Error {
  try {
    getEnv(source(values));
  } catch (caught) {
    if (caught instanceof Error) return caught;
  }
  throw new Error("getEnv accepted the values");
}

describe("getEnv", () => {
  it.each([
    { DATABASE_URL: "postgres://user:pass@127.0.0.1:5432/db" },
    { APP_URL: "https://example.com" },
    { SUPABASE_URL: "http://localhost:55421" },
    { SUPABASE_URL: "https://auth.example.com" },
  ])("accepts %j", (values) => {
    expect(getEnv(source(values))).toEqual({
      ...valid,
      ...values,
      DEMO_MODE: false,
      AI_MODEL: "claude-haiku-5-5",
      AGENT_DAILY_LIMIT: 200,
    });
  });

  it.each([
    [undefined, undefined],
    [" ", undefined],
    [" sk-ant-example\n", "sk-ant-example"],
  ])("reads ANTHROPIC_API_KEY %j as %j", (value, expected) => {
    const env = getEnv(source({ ANTHROPIC_API_KEY: value }));
    expect(env.ANTHROPIC_API_KEY).toBe(expected);
  });

  it.each([
    ["", "claude-haiku-5-5"],
    ["claude-sonnet-5-6", "claude-sonnet-5-6"],
  ])("reads AI_MODEL %j as %j", (value, expected) => {
    expect(getEnv(source({ AI_MODEL: value })).AI_MODEL).toBe(expected);
  });

  it.each([
    ["", 200],
    ["0", 0],
    [" 50 ", 50],
  ])("reads AGENT_DAILY_LIMIT %j as %j", (value, expected) => {
    const env = getEnv(source({ AGENT_DAILY_LIMIT: value }));
    expect(env.AGENT_DAILY_LIMIT).toBe(expected);
  });

  it.each([
    [undefined, false],
    ["false", false],
    ["true", true],
  ])("reads DEMO_MODE %j as %j", (value, expected) => {
    expect(getEnv(source({ DEMO_MODE: value })).DEMO_MODE).toBe(expected);
  });

  it.each(Object.keys(valid))("names a missing %s", (name) => {
    expect(() => getEnv(source({ [name]: undefined }))).toThrow(
      `${name} (missing)`,
    );
    expect(() => getEnv(source({ [name]: "" }))).toThrow(`${name} (missing)`);
  });

  it.each([
    ["DATABASE_URL", "not-a-url-s3cret"],
    ["DATABASE_URL", "mysql://user:s3cret@127.0.0.1/db"],
    ["APP_URL", "http://s3cret.example.com"],
    ["APP_URL", "https://s3cret.example.com/"],
    ["APP_URL", "https://s3cret.example.com/painel"],
    ["SUPABASE_URL", "ftp://s3cret.example.com"],
    ["SUPABASE_URL", "http://s3cret.example.com"],
    ["SUPABASE_PUBLISHABLE_KEY", "sb_secret_s3cret"],
    ["DEMO_MODE", "s3cret"],
    ["AGENT_DAILY_LIMIT", "s3cret"],
    ["AGENT_DAILY_LIMIT", "-1"],
  ])("names an invalid %s without its value (%#)", (name, value) => {
    const error = errorOf({ [name]: value });

    expect(error.message).toContain(`${name} (invalid)`);
    expect(error.message).not.toContain("s3cret");
    expect(error.cause).toBeUndefined();
  });
});
