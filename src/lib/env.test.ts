import { describe, expect, it } from "vitest";
import { getEnv } from "./env";

function source(values: Record<string, string>): NodeJS.ProcessEnv {
  return { NODE_ENV: "test", ...values };
}

describe("getEnv", () => {
  it.each(["postgresql", "postgres"])("accepts a %s:// URL", (protocol) => {
    const url = `${protocol}://user:pass@127.0.0.1:5432/db`;

    expect(getEnv(source({ DATABASE_URL: url }))).toEqual({
      DATABASE_URL: url,
    });
  });

  it("names a missing variable", () => {
    expect(() => getEnv(source({}))).toThrow("DATABASE_URL (missing)");
  });

  it("treats an empty variable as missing", () => {
    expect(() => getEnv(source({ DATABASE_URL: "" }))).toThrow(
      "DATABASE_URL (missing)",
    );
  });

  it.each(["not-a-url-s3cret", "mysql://user:s3cret@127.0.0.1/db"])(
    "names an invalid variable without its value",
    (value) => {
      let error: unknown;
      try {
        getEnv(source({ DATABASE_URL: value }));
      } catch (caught) {
        error = caught;
      }

      expect(error).toBeInstanceOf(Error);
      expect(String(error)).toContain("DATABASE_URL (invalid)");
      expect(String(error)).not.toContain("s3cret");
      expect((error as Error).cause).toBeUndefined();
    },
  );
});
