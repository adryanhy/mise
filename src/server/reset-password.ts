import "server-only";
import { createTemporaryClient, isRefusal } from "./supabase";

export type ResetResult =
  | "changed"
  /** The code is wrong, expired or already used. */
  | "invalid_link"
  /** The code was not checked, so it may still work. */
  | "unavailable"
  /** From here on, the code is used. */
  | "same_password"
  | "not_changed"
  | "sessions_not_ended";

type Failure = { code?: string; name: string; status?: number };

/** Gives what went wrong, also when the library throws. */
async function failureOf(
  step: () => Promise<{ error: Failure | null }>,
): Promise<Failure | null> {
  try {
    return (await step()).error;
  } catch (error) {
    return { name: error instanceof Error ? error.name : "unknown" };
  }
}

// The codes have no personal data.
const codeOf = ({ code, name }: Failure) => code ?? name;

/** Uses the code of the link to change the password, and ends every session. */
export async function resetPassword(
  tokenHash: string,
  password: string,
): Promise<ResetResult> {
  // Its session is never written anywhere.
  const { auth } = createTemporaryClient();
  let accessToken = "";

  const refused = await failureOf(async () => {
    const { data, error } = await auth.verifyOtp({
      type: "recovery",
      token_hash: tokenHash,
    });
    accessToken = data.session?.access_token ?? "";
    return { error };
  });
  if (refused && isRefusal(refused)) return "invalid_link";
  if (refused || !accessToken) {
    const reason = refused ? codeOf(refused) : "no_session";
    console.error(`Password link not checked: ${reason}`);
    return "unavailable";
  }

  // auth.signOut hides some refusals, and here every one of them matters.
  const endSessions = (scope: "global" | "local") =>
    failureOf(() => auth.admin.signOut(accessToken, scope));

  const unchanged = await failureOf(() => auth.updateUser({ password }));
  if (unchanged) {
    const stillOpen = await endSessions("local");
    if (stillOpen) {
      console.error(`Link session not ended: ${codeOf(stillOpen)}`);
    }
    if (unchanged.code === "same_password") return "same_password";
    console.error(`Password not changed: ${codeOf(unchanged)}`);
    return "not_changed";
  }

  const stillOpen =
    (await endSessions("global")) && (await endSessions("global"));
  if (!stillOpen) return "changed";
  console.error(`password_reset_sessions_not_ended: ${codeOf(stillOpen)}`);
  return "sessions_not_ended";
}
