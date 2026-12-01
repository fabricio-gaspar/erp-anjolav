import { coreAdminActivationEnabled } from "./coreDevMode";

export type ActivationSecret = { has: () => boolean; take: () => string | null; clear: () => void };
export type ActivationCapture = { secret: ActivationSecret | null; blocked: boolean };

// Called synchronously before loading the application or starting the router.
export function captureAdminActivationFragment(): ActivationCapture | null {
  const atPage = window.location.pathname === "/ativacao-admin";
  const raw = window.location.hash.slice(1);
  const params = new URLSearchParams(raw);
  if (!atPage && !params.getAll("action").includes("admin-activate")) return null;
  try {
    window.history.replaceState(window.history.state, "", window.location.pathname);
  } catch {
    // Do not initialize the app if the secret could not be removed from this history entry.
    return { secret: null, blocked: true };
  }
  if (!atPage || !coreAdminActivationEnabled()) return { secret: null, blocked: true };
  const actions = params.getAll("action");
  const tokens = params.getAll("token");
  if ([...params.keys()].length !== 2 || actions.length !== 1 || actions[0] !== "admin-activate" ||
      tokens.length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(tokens[0])) return { secret: null, blocked: false };
  let token: string | null = tokens[0];
  const clear = () => { token = null; };
  window.addEventListener("pagehide", clear, { once: true });
  window.addEventListener("popstate", clear, { once: true });
  window.setTimeout(clear, 30 * 60 * 1000);
  return { secret: { has: () => token !== null, clear, take: () => { const value = token; clear(); return value; } }, blocked: false };
}
