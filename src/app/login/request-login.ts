import { internalPath } from "@/lib/internal-path";

const WRONG_CREDENTIALS = "E-mail ou senha não conferem. Tente de novo.";
const UNAVAILABLE =
  "Não foi possível entrar agora. Tente de novo em alguns minutos.";

/** `isRefused` is when the person can correct what they typed. */
export type LoginFailure = { error: string; isRefused: boolean };

/**
 * Sends the login and gives where to go, or the message to show. A refusal is
 * read only from the status: the body may come from outside of the application.
 */
export async function requestLogin(login: {
  email: unknown;
  password: unknown;
  next: string;
}): Promise<{ redirectTo: string } | LoginFailure> {
  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(login),
    });
    if (response.ok) {
      const { redirectTo } = await response.json();
      return { redirectTo: internalPath(redirectTo) };
    }
    const isRefused = response.status === 400 || response.status === 401;
    return { error: isRefused ? WRONG_CREDENTIALS : UNAVAILABLE, isRefused };
  } catch {
    return { error: UNAVAILABLE, isRefused: false };
  }
}
