import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { ask } from "./ask";

async function answer(hidden: boolean) {
  const input = new PassThrough();
  const output = new PassThrough();
  const result = ask("Pergunta: ", { hidden }, { input, output });
  for (const key of "s3cret") input.write(key);
  input.write("\r");
  return { value: await result, screen: String(output.read()) };
}

describe("ask", () => {
  it("shows an ordinary answer", async () => {
    const { value, screen } = await answer(false);

    expect(value).toBe("s3cret");
    expect(screen).toContain("s3cret");
  });

  it("never shows a hidden answer", async () => {
    const { value, screen } = await answer(true);

    expect(value).toBe("s3cret");
    expect(screen).toBe("Pergunta: \n");
  });
});
