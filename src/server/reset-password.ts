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

/** Ends every session of the account, with one more try. */
async function endAllSessions(
  auth: ReturnType<typeof createTemporaryClient>["auth"],
  accessToken: string,
): Promise<boolean> {
  // auth.signOut hides some refusals, and here every one of them matters.
  const end = () => failureOf(() => auth.admin.signOut(accessToken, "global"));

  const stillOpen = (await end()) && (await end());
  if (!stillOpen) return true;
  console.error(`password_reset_sessions_not_ended: ${codeOf(stillOpen)}`);
  return false;
}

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

  // The password may have changed even when this fails: only the answer may be
  // lost. So every session ends in all cases.
  const failed = await failureOf(() => auth.updateUser({ password }));
  const ended = await endAllSessions(auth, accessToken);

  if (failed?.code === "same_password") return "same_password";
  if (failed) {
    console.error(`Password change not confirmed: ${codeOf(failed)}`);
    return "not_changed";
  }
  return ended ? "changed" : "sessions_not_ended";
}
