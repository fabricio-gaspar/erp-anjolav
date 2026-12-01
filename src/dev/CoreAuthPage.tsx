import { useState, type FormEvent } from "react";
import { CoreAuthProvider, useCoreAuth } from "./CoreAuthProvider";
import type { CustomerSearchArea, CustomerSearchItem } from "@/lib/coreCustomerClient";

const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
const fieldClass = "mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-900";
const buttonClass = "rounded bg-sky-800 px-4 py-2 text-white disabled:opacity-50";

function SessionPanel({ selectedMode }: { selectedMode: boolean }) {
  const auth = useCoreAuth();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "activate" | "request-reset" | "reset">("login");
  const [oneTimeToken, setOneTimeToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [code, setCode] = useState("");
  const [tenant, setTenant] = useState("");
  const [area, setArea] = useState<CustomerSearchArea>("residencial");
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<CustomerSearchItem[] | null>(null);
  const [message, setMessage] = useState("");

  async function perform(action: () => Promise<void>, success: string) {
    setMessage("");
    try { await action(); setMessage(success); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Operação indisponível."); }
  }
  function signIn(event: FormEvent) {
    event.preventDefault();
    setResults(null);
    void perform(async () => { try { await auth.login(login.trim(), password); } finally { setPassword(""); } }, "Resposta de autenticação recebida.");
  }
  function changeMode(next: typeof mode) {
    setMode(next);
    setPassword("");
    setOneTimeToken("");
    setNewPassword("");
    setConfirmation("");
    setMessage("");
  }
  function requestReset(event: FormEvent) {
    event.preventDefault();
    void perform(
      () => auth.requestPasswordReset(login.trim()),
      "Se a conta estiver apta, a solicitação foi registrada. A entrega do token depende da configuração de DEV.",
    );
  }
  function completePasswordFlow(event: FormEvent) {
    event.preventDefault();
    if (newPassword !== confirmation) {
      setMessage("As senhas não coincidem.");
      return;
    }
    setResults(null);
    void perform(async () => {
      try {
        if (mode === "activate") await auth.activate(oneTimeToken.trim(), newPassword);
        else if (mode === "reset") await auth.resetPassword(oneTimeToken.trim(), newPassword);
        setMode("login");
      } finally {
        setOneTimeToken("");
        setNewPassword("");
        setConfirmation("");
      }
    }, "Operação concluída. Continue a autenticação se necessário.");
  }
  function verify(event: FormEvent) {
    event.preventDefault();
    void perform(async () => { try { await auth.verify(code); } finally { setCode(""); } }, "Sessão autenticada.");
  }
  function search(event: FormEvent) {
    event.preventDefault();
    setResults(null);
    void perform(async () => { const found = await auth.search({ tenantId: tenant.trim(), area, term: term.trim() }); setResults(found.items); }, "Pesquisa concluída.");
  }
  const company = auth.state.context?.securityContext.tenantId;
  return (
    <main className="mx-auto max-w-2xl space-y-5 p-6 text-slate-900">
      <h1 className="text-2xl font-bold">Autenticação própria · DEV local</h1>
      <p className="text-sm text-slate-600">Use somente dados fictícios e uma aba. Esta sessão é independente do acesso operacional do ERP.</p>
      {selectedMode && <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">Modo de autenticação própria ativo para DEV local. As telas operacionais ainda não estão disponíveis neste modo.</p>}
      <p role="status" aria-live="polite">{message}</p>
      {auth.state.phase === "signed_out" && <section className="space-y-4 rounded border p-5">
        {mode === "login" && <>
          <form onSubmit={signIn} className="space-y-3">
            <label className="block">Login<input className={fieldClass} value={login} onChange={e => setLogin(e.target.value)} autoComplete="off" required /></label>
            <label className="block">Senha<input className={fieldClass} type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="off" required /></label>
            <button className={buttonClass} disabled={auth.busy}>Entrar</button>
          </form>
          <button type="button" className={buttonClass} disabled={auth.busy} onClick={() => void perform(auth.refresh, "Sessão restaurada.")}>Restaurar sessão</button>
        </>}
        {mode === "request-reset" && <form onSubmit={requestReset} className="space-y-3">
          <h2 className="font-semibold">Solicitar recuperação</h2>
          <label className="block">Login ou e-mail<input className={fieldClass} value={login} onChange={e => setLogin(e.target.value)} autoComplete="off" required /></label>
          <button className={buttonClass} disabled={auth.busy}>Solicitar</button>
        </form>}
        {(mode === "activate" || mode === "reset") && <form onSubmit={completePasswordFlow} className="space-y-3">
          <h2 className="font-semibold">{mode === "activate" ? "Ativar conta" : "Definir nova senha"}</h2>
          <p className="text-sm text-slate-600">Cole o token recebido pelo canal seguro de DEV. Ele não é incluído no endereço da página.</p>
          <label className="block">Token de uso único<input className={fieldClass} type="password" value={oneTimeToken} onChange={e => setOneTimeToken(e.target.value)} minLength={32} autoComplete="off" required /></label>
          <p className="text-sm text-slate-600">Use de 12 a 128 caracteres, incluindo maiúscula, minúscula, número e caractere especial.</p>
          <label className="block">Nova senha<input className={fieldClass} type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} minLength={12} maxLength={128} autoComplete="new-password" required /></label>
          <label className="block">Confirmar senha<input className={fieldClass} type="password" value={confirmation} onChange={e => setConfirmation(e.target.value)} minLength={12} maxLength={128} autoComplete="new-password" required /></label>
          <button className={buttonClass} disabled={auth.busy}>{mode === "activate" ? "Ativar" : "Atualizar senha"}</button>
        </form>}
        <nav aria-label="Opções de acesso" className="flex flex-wrap gap-3 text-sm text-sky-800">
          {mode !== "login" && <button type="button" className="underline" disabled={auth.busy} onClick={() => changeMode("login")}>Entrar</button>}
          {mode !== "activate" && <button type="button" className="underline" disabled={auth.busy} onClick={() => changeMode("activate")}>Ativar conta</button>}
          {mode !== "request-reset" && <button type="button" className="underline" disabled={auth.busy} onClick={() => changeMode("request-reset")}>Solicitar recuperação</button>}
          {mode !== "reset" && <button type="button" className="underline" disabled={auth.busy} onClick={() => changeMode("reset")}>Usar token de recuperação</button>}
        </nav>
      </section>}
      {auth.state.phase === "challenge" && <section className="space-y-4 rounded border p-5">
        <h2 className="font-semibold">Confirmação em duas etapas</h2>
        {auth.state.challenge?.needsEnrollment && <button type="button" className={buttonClass} disabled={auth.busy} onClick={() => void perform(auth.enroll, "Autenticador preparado.")}>Preparar autenticador</button>}
        {auth.state.challenge?.secret && <p className="break-all">Chave do autenticador de DEV: <strong>{auth.state.challenge.secret}</strong></p>}
        {auth.state.challenge?.factorId && <form onSubmit={verify} className="space-y-3">
          <label className="block">Código<input className={fieldClass} value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>
          <button className={buttonClass} disabled={auth.busy}>Confirmar</button>
        </form>}
      </section>}
      {auth.state.phase === "authenticated" && <section className="space-y-4 rounded border p-5">
        <h2 className="font-semibold">Sessão autenticada</h2>
        <p className="break-all text-sm">Empresa ativa: {typeof company === "string" ? company : "não informada"}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} disabled={auth.busy} onClick={() => { setResults(null); void perform(auth.refresh, "Sessão renovada."); }}>Renovar sessão</button>
          <button type="button" className={buttonClass} disabled={auth.busy} onClick={() => { setResults(null); void perform(auth.logout, "Sessão encerrada."); }}>Sair</button>
        </div>
        <form onSubmit={search} className="space-y-3 border-t pt-4">
          <h3 className="font-semibold">Buscar clientes fictícios</h3>
          <label className="block">ID da empresa<input className={fieldClass} value={tenant} onChange={e => setTenant(e.target.value)} placeholder={typeof company === "string" ? company : "UUID da empresa"} required /></label>
          <label className="block">Área<select className={fieldClass} value={area} onChange={e => setArea(e.target.value as CustomerSearchArea)}><option value="residencial">Residencial</option><option value="industrial">Industrial</option></select></label>
          <label className="block">Termo<input className={fieldClass} value={term} onChange={e => setTerm(e.target.value)} maxLength={120} required /></label>
          <button className={buttonClass} disabled={auth.busy}>Buscar</button>
        </form>
        {results && <pre className="overflow-auto whitespace-pre-wrap break-all rounded bg-slate-100 p-3 text-sm">{JSON.stringify(results, null, 2)}</pre>}
      </section>}
      {!selectedMode && <a className="text-sm text-sky-800 underline" href="/login">Voltar ao login do ERP</a>}
    </main>
  );
}

export default function CoreAuthPage({ selectedMode = false }: { selectedMode?: boolean }) {
  const origin = import.meta.env.VITE_CORE_API_DEV_ORIGIN?.trim();
  try {
    if (!import.meta.env.DEV || !loopback.has(window.location.hostname) || !origin) throw new Error("Configure a origem da API DEV e acesse pelo servidor local.");
    const url = new URL(origin);
    if (!loopback.has(url.hostname) || url.hostname !== window.location.hostname) throw new Error("A API deve usar o mesmo hostname local do navegador.");
    if (!(["http:", "https:"].includes(url.protocol)) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Configure somente a origem local da API, sem caminho ou credenciais.");
    return <CoreAuthProvider origin={origin}><SessionPanel selectedMode={selectedMode} /></CoreAuthProvider>;
  } catch (error) {
    return <main className="p-6" role="alert">{error instanceof Error ? error.message : "Configuração inválida."}</main>;
  }
}
