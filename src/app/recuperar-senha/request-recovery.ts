/** True when the request was received, which does not mean that there is an account. */
export async function requestRecovery(email: unknown): Promise<boolean> {
  try {
    const response = await fetch("/api/auth/recuperar-senha", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
