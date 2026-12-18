import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SUPABASE_CA } from "../server/supabase-ca";
import {
  appPoolConfig,
  isSupabaseHost,
  migrationUrl,
  SUPABASE_CA_FILE,
} from "./database-url";

const POOLER = "aws-0-sa-east-1.pooler.supabase.com";
const runtime = `postgresql://app_runtime.ref:pw@${POOLER}:6543/postgres?schema=app`;
const migration = `postgresql://postgres.ref:pw@${POOLER}:5432/postgres?schema=app`;
const local = "postgresql://app_runtime:pw@127.0.0.1:55432/mise?schema=app";

describe("the certificate of the Supabase", () => {
  it("is the same in both files and is the published root", () => {
    const file = readFileSync(SUPABASE_CA_FILE, "utf8");
    expect(SUPABASE_CA.trim()).toBe(file.trim());

    const certificate = new X509Certificate(file);
    expect(certificate.subject).toContain("CN=Supabase Root 2021 CA");
    expect(certificate.fingerprint256).toBe(
      "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA",
    );
  });
});

describe("isSupabaseHost", () => {
  it.each([
    [runtime, true],
    ["postgresql://u:p@db.ref.supabase.co:5432/postgres", true],
    [local, false],
    ["postgresql://u:p@supabase.com.example.com:5432/db", false],
    ["postgresql://u:p@evilsupabase.com:5432/db", false],
  ])("%s is %s", (value, expected) => {
    expect(isSupabaseHost(value)).toBe(expected);
  });
});

describe("appPoolConfig", () => {
  it("leaves a local database as it is", () => {
    expect(appPoolConfig(local, "ca")).toEqual({
      connectionString: local,
      connectionTimeoutMillis: 5_000,
    });
  });

  it.each([
    "",
    "&sslmode=disable",
    "&sslmode=no-verify&sslrootcert=x.crt",
    "&ssl=0",
    "&ssl=false",
    "&SSL=0&SSLMODE=disable",
    "&uselibpqcompat=true&sslmode=disable",
  ])("always checks the certificate of the Supabase (%s)", (params) => {
    const config = appPoolConfig(runtime + params, "ca");

    expect(config).toEqual({
      connectionString: runtime,
      connectionTimeoutMillis: 5_000,
      ssl: { ca: "ca" },
    });
  });
});

describe("migrationUrl", () => {
  it.each(["", local])("leaves %j as it is", (value) => {
    expect(migrationUrl(value, "/ca.crt")).toBe(value);
  });

  it.each([
    "",
    "&sslmode=disable&sslaccept=accept_invalid_certs",
    "&ssl=0&SSLMODE=disable&sslidentity=x.p12",
  ])("always checks the certificate of the Supabase (%s)", (params) => {
    const url = new URL(migrationUrl(migration + params, "/a b/ca.crt"));

    expect(url.username).toBe("postgres.ref");
    expect(url.port).toBe("5432");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      schema: "app",
      sslmode: "require",
      sslaccept: "strict",
      sslcert: "/a b/ca.crt",
    });
  });
});
