import { internalPath } from "@/lib/internal-path";

const WRONG_CREDENTIALS = "E-mail ou senha incorretos";
const UNAVAILABLE =
  "Não foi possível entrar agora. Tente de novo em alguns minutos.";

/**
 * Sends the login and gives where to go, or the message to show. A refusal is
 * read only from the status: the body may come from outside of the application.
 */
export async function requestLogin(login: {
  email: unknown;
  password: unknown;
  next: string;
}): Promise<{ redirectTo: string } | { error: string }> {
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
    const isWrong = response.status === 400 || response.status === 401;
    return { error: isWrong ? WRONG_CREDENTIALS : UNAVAILABLE };
  } catch {
    return { error: UNAVAILABLE };
  }
}
