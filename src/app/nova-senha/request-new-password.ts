const INVALID_LINK = "Este link não vale mais. Peça outro.";
const UNAVAILABLE =
  "Não foi possível trocar a senha agora. Tente de novo em alguns minutos.";

/** The failures after which only another link works. */
const NEEDS_NEW_LINK: Record<string, string> = {
  invalid_link: INVALID_LINK,
  same_password:
    "A nova senha é igual à atual, e o link já foi usado. Peça outro e escolha uma senha diferente.",
  not_changed:
    "Não conseguimos confirmar a troca da senha, e o link já foi usado. Peça outro e tente de novo.",
  sessions_not_ended:
    "Senha alterada, mas não conseguimos encerrar os outros acessos. Eles podem continuar abertos até você trocar a senha de novo. Espere 5 minutos e peça um novo link.",
};

export type NewPasswordResult =
  { ok: true } | { ok: false; message: string; needsNewLink: boolean };

async function reasonOf(response: Response): Promise<unknown> {
  try {
    return (await response.json()).reason;
  } catch {
    // The limit of attempts answers with a page of its own.
    return undefined;
  }
}

export async function requestNewPassword(
  tokenHash: string,
  password: string,
): Promise<NewPasswordResult> {
  try {
    const response = await fetch("/api/auth/nova-senha", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tokenHash, password }),
    });
    if (response.ok) return { ok: true };

    const reason = await reasonOf(response);
    if (typeof reason === "string" && Object.hasOwn(NEEDS_NEW_LINK, reason)) {
      const message = NEEDS_NEW_LINK[reason] ?? INVALID_LINK;
      return { ok: false, message, needsNewLink: true };
    }
  } catch {
    // No answer: the code may still work.
  }
  return { ok: false, message: UNAVAILABLE, needsNewLink: false };
}
