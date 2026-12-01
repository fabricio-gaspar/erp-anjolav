import type { createCoreAuthClient } from "@/lib/coreAuthClient";

// JWT claims are used only to maintain local UI state; the API verifies every request.
export function sessionExpiry(accessToken: string, expiresIn: number): number {
  try {
    const payload = accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(payload));
    if (!Number.isSafeInteger(claims.exp)) throw new Error("invalid exp");
    const expiresAt = Math.min(claims.exp * 1000, Date.now() + expiresIn * 1000);
    if (expiresAt <= Date.now()) throw new Error("expired");
    return expiresAt;
  } catch { throw new Error("Sessão recebida inválida ou expirada."); }
}

export function sessionAccountId(accessToken: string): string {
  try {
    const payload = accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const id = JSON.parse(atob(payload)).sub;
    if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error();
    return id.toLowerCase();
  } catch { throw new Error("Identidade da sessão indisponível."); }
}

export async function changeOwnPassword(
  client: Pick<ReturnType<typeof createCoreAuthClient>, "changePassword" | "context" | "clearAccessToken">,
  accountId: string,
  currentPassword: string,
  password: string,
) {
  try {
    const session = await client.changePassword(currentPassword, password);
    const nextAccountId = sessionAccountId(session.accessToken);
    if (nextAccountId !== accountId) throw new Error("Identidade da sessão alterada.");
    const expiresAt = sessionExpiry(session.accessToken, session.accessTokenExpiresIn);
    const context = await client.context();
    if (expiresAt <= Date.now()) throw new Error("Sessão expirada.");
    return { context, accountId: nextAccountId, expiresAt };
  } catch {
    // Even an unsuccessful or lost response may have changed server credentials.
    client.clearAccessToken();
    throw new Error("Não foi possível confirmar a alteração. Entre novamente e verifique qual senha está válida.");
  }
}
