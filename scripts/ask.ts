import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

type Terminal = { input: NodeJS.ReadableStream; output: NodeJS.WritableStream };

/** Asks on the terminal. A hidden answer is never written back to the screen. */
export async function ask(
  question: string,
  { hidden = false } = {},
  { input, output }: Terminal = {
    input: process.stdin,
    output: process.stdout,
  },
): Promise<string> {
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const readline = createInterface({
    input,
    output: hidden ? silent : output,
    terminal: true,
  });
  readline.on("SIGINT", () => process.exit(130));
  try {
    if (hidden) output.write(question);
    return await readline.question(hidden ? "" : question);
  } finally {
    readline.close();
    if (hidden) output.write("\n");
  }
}
