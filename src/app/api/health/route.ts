import { getEnv } from "@/lib/env";
import { databaseRole } from "@/server/with-store";

// Asks the database on every request, never at build time.
export const dynamic = "force-dynamic";

const headers = { "cache-control": "no-store" };

/** Public, so the answer never says what failed. The log has only a code. */
export async function GET() {
  try {
    getEnv();
    // Another role would make every page fail, so it is not healthy either.
    if ((await databaseRole()) !== "app_runtime")
      throw new Error("unexpected_role");
    return Response.json({ status: "ok" }, { headers });
  } catch (error) {
    console.error(`Health check failed: ${codeOf(error)}`);
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}

function codeOf(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  const { code } = error as { code?: unknown };
  if (typeof code === "string" && /^\w{1,40}$/.test(code)) return code;
  return error.message === "unexpected_role" ? error.message : error.name;
}
