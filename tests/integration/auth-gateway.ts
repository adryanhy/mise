import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

type LinkSession = { access_token: string; refresh_token: string };

/**
 * Stands between the application and the local Supabase, to count what reaches
 * it and to simulate a failure.
 */
export async function startAuthGateway() {
  const target = process.env.SUPABASE_URL ?? "";
  const gateway = {
    url: "",
    /** Paths that the application asked for. */
    calls: [] as string[],
    /** The session that the last link opened. It never leaves the server. */
    linkSession: undefined as LinkSession | undefined,
    /** Gives the status to answer with, instead of asking the Supabase. */
    failure: (path: string): number | undefined | Promise<number | undefined> =>
      void path,
    /** Asks the Supabase, but gives this status instead of its answer. */
    lostAnswer: (path: string): number | undefined => void path,
    get keyCalls() {
      return this.calls.filter((path) => path.endsWith("/jwks.json")).length;
    },
    /** Everything except the list of public keys. */
    get otherCalls() {
      return this.calls.filter((path) => !path.endsWith("/jwks.json"));
    },
    stop: () => new Promise((done) => server.close(done)),
  };

  const server = createServer(async (request, response) => {
    const path = request.url ?? "";
    gateway.calls.push(path);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);

    const simulate = (status: number) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end('{"code":"simulated","message":"simulated"}');
    };
    const status = await gateway.failure(path);
    if (status) return simulate(status);

    const headers = new Headers();
    for (const name of ["apikey", "authorization", "content-type"]) {
      const value = request.headers[name];
      if (typeof value === "string") headers.set(name, value);
    }
    const answer = await fetch(target + path, {
      method: request.method,
      headers,
      body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
    });
    const text = await answer.text();
    if (path.endsWith("/verify") && answer.ok) {
      gateway.linkSession = JSON.parse(text);
    }
    const lost = gateway.lostAnswer(path);
    if (lost) return simulate(lost);

    response.writeHead(answer.status, {
      "content-type": answer.headers.get("content-type") ?? "text/plain",
    });
    response.end(text);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  gateway.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return gateway;
}
