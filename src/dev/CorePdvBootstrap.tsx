import { useState, type FormEvent, type ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";
import { PdvCustomerApiContext, type PdvCustomerApiSession } from "@/contexts/PdvCustomerApiContext";
import { CoreAuthProvider, useCoreAuth } from "./CoreAuthProvider";

function CorePdvSessionPanel() {
  const auth = useCoreAuth();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const cls = "w-full rounded border border-slate-300 p-1 text-slate-900";
  const run = async (action: () => Promise<void>) => {
    setError(null);
    try { await action(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Operação indisponível."); }
  };
  function signIn(event: FormEvent) {
    event.preventDefault();
    void run(async () => { try { await auth.login(login.trim(), password); } finally { setPassword(""); } });
  }
  return <aside className="fixed bottom-3 right-3 z-[100] w-72 rounded-lg border bg-white p-3 text-sm text-slate-900 shadow-lg" aria-label="Sessão API de clientes DEV">
    <details>
      <summary className="cursor-pointer font-semibold">API clientes DEV: {auth.state.phase === "authenticated" ? "conectada" : "desconectada"}</summary>
      <p className="mt-2 text-xs">Use a mesma conta e empresa do ERP. Sem autenticação própria, a busca fica bloqueada.</p>
      {(error || auth.notice) && <p className="mt-2 text-xs text-red-700" role="alert">{error || auth.notice}</p>}
      {auth.state.phase === "signed_out" && <div className="mt-2 space-y-2">
        <form onSubmit={signIn} className="space-y-2">
          <label className="block text-xs">Login<input className={cls} value={login} onChange={event => setLogin(event.target.value)} autoComplete="off" required /></label>
          <label className="block text-xs">Senha<input className={cls} type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="off" required /></label>
          <button className="rounded bg-sky-800 px-2 py-1 text-white disabled:opacity-50" disabled={auth.busy}>Conectar</button>
        </form>
        <button type="button" className="underline" disabled={auth.busy} onClick={() => void run(auth.refresh)}>Restaurar sessão</button>
      </div>}
      {auth.state.phase === "challenge" && <div className="mt-2 space-y-2">
        {auth.state.challenge?.needsEnrollment && <button type="button" className="underline" disabled={auth.busy} onClick={() => void run(auth.enroll)}>Configurar autenticador</button>}
        {auth.state.challenge?.uri && auth.state.challenge.secret && <div><QRCodeSVG value={auth.state.challenge.uri} size={150} /><code className="break-all text-xs">{auth.state.challenge.secret}</code></div>}
        {auth.state.challenge?.factorId && <form onSubmit={event => {
          event.preventDefault();
          void run(async () => { try { await auth.verify(code); } finally { setCode(""); } });
        }} className="space-y-2">
          <label className="block text-xs">Código de 6 dígitos<input className={cls} value={code} onChange={event => setCode(event.target.value)} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required /></label>
          <button className="rounded bg-sky-800 px-2 py-1 text-white disabled:opacity-50" disabled={auth.busy}>Confirmar</button>
        </form>}
        <button type="button" className="underline" disabled={auth.busy} onClick={auth.cancelChallenge}>Cancelar</button>
      </div>}
      {auth.state.phase === "authenticated" && <button type="button" className="mt-2 underline" disabled={auth.busy} onClick={() => void run(auth.logout)}>Encerrar sessão da API</button>}
    </details>
  </aside>;
}

function CorePdvBridge({ children }: { children: ReactNode }) {
  const auth = useCoreAuth();
  const state = auth.state;
  const employeeId = state.context?.profile.id;
  const tenantId = state.context?.securityContext.tenantId;
  const [offlineAccess, setOfflineAccess] = useState<{ scope: string; areas: string[] }>({ scope: "", areas: [] });
  const scope = state.cacheScope;
  const session: PdvCustomerApiSession | null = state.phase === "authenticated" && typeof employeeId === "string" && typeof tenantId === "string" && state.expiresAt && scope
    ? {
      employeeId, tenantId, expiresAt: state.expiresAt, cacheScope: scope,
      offlineAreas: offlineAccess.scope === scope ? offlineAccess.areas : [],
      search: async (input, signal) => {
        const result = await auth.search(input, signal);
        if (!signal?.aborted) setOfflineAccess(previous =>
          previous.scope === scope && previous.areas.includes(input.area) ? previous : {
            scope,
            areas: [...new Set([...(previous.scope === scope ? previous.areas : []), input.area])],
          });
        return result;
      },
    }
    : null;
  return <PdvCustomerApiContext.Provider value={session}>{children}<CorePdvSessionPanel /></PdvCustomerApiContext.Provider>;
}

export default function CorePdvBootstrap({ children }: { children: ReactNode }) {
  const configured = import.meta.env.VITE_CORE_API_DEV_ORIGIN?.trim();
  try {
    if (!import.meta.env.DEV || import.meta.env.VITE_APP_ENV !== "development" || !configured) throw new Error("Configure a origem local da API para a busca DEV.");
    const url = new URL(configured);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname) || url.hostname !== window.location.hostname ||
        !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      throw new Error("A API de clientes deve usar a mesma origem local, sem caminho ou credenciais.");
    }
    return <CoreAuthProvider origin={configured}><CorePdvBridge>{children}</CorePdvBridge></CoreAuthProvider>;
  } catch (error) {
    return <main className="p-6" role="alert">{error instanceof Error ? error.message : "Configuração inválida."}</main>;
  }
}
