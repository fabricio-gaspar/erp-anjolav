import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { useCoreAuth } from "./CoreAuthProvider";
import { coreAdminActivationEnabled } from "./coreDevMode";
import type { ActivationSecret } from "./adminActivationFragment";

const validPassword = (value: string) => value.length >= 12 && value.length <= 128 &&
  /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function CoreAdminActivationConsume({ secret }: { secret: ActivationSecret | null }) {
  const auth = useCoreAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const submitted = useRef(false);
  if (!coreAdminActivationEnabled()) return <main role="alert">Ativação indisponível.</main>;
  if (attempted && auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  if (attempted && auth.state.phase === "authenticated") return <Navigate to="/" replace />;
  if (auth.state.phase !== "signed_out") return <main role="alert">Encerre a sessão e solicite um novo link antes de ativar outra conta.</main>;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitted.current || auth.busy) return;
    if (!validPassword(password) || password !== confirmation) {
      setError("Use 12 a 128 caracteres, com maiúscula, minúscula, número e símbolo; confirme a mesma senha.");
      return;
    }
    const token = secret?.take();
    if (!token) { setError("Link indisponível. Solicite um novo ao administrador."); return; }
    submitted.current = true;
    setError(null);
    setAttempted(true);
    try { await auth.consumeAdminActivation(token, password); }
    catch { setError("Não foi possível confirmar a ativação. Solicite um novo link; o anterior pode já ter sido usado."); }
    finally { setPassword(""); setConfirmation(""); }
  }
  return <AuthShell badge="Ativação DEV" title="Defina sua senha" subtitle="Use uma janela DEV separada. A ativação inicia a sessão da conta destinatária.">
    {!secret?.has() && !attempted ? <p role="alert">Link inválido ou indisponível. Solicite um novo ao administrador.</p> :
      <form onSubmit={submit} className="space-y-4" autoComplete="off">
        <p className="text-sm">A senha deve ter 12 a 128 caracteres, incluindo maiúscula, minúscula, número e símbolo.</p>
        <label className="block">Senha<input className="block w-full rounded border p-2" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} disabled={auth.busy || submitted.current} onChange={event => setPassword(event.target.value)} /></label>
        <label className="block">Confirme a senha<input className="block w-full rounded border p-2" type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirmation} disabled={auth.busy || submitted.current} onChange={event => setConfirmation(event.target.value)} /></label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={auth.busy || submitted.current}>Ativar conta</Button>
      </form>}
  </AuthShell>;
}

export function CoreAdminActivationIssue() {
  const auth = useCoreAuth();
  const [target, setTarget] = useState("");
  const [result, setResult] = useState<{ activationUrl: string; expiresAt: string; scope: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(null), Math.max(0, Date.parse(result.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [result]);
  if (!coreAdminActivationEnabled()) return <main role="alert">Ativação indisponível.</main>;
  if (auth.state.phase === "signed_out") return <Navigate to="/login" replace />;
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  if (auth.state.context?.securityContext.isAdmin !== true || !auth.state.expiresAt || Date.now() >= auth.state.expiresAt) return <main role="alert">Emissão permitida somente ao administrador autenticado.</main>;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResult(null); setError(null);
    const id = target.trim();
    if (!uuid.test(id)) { setError("Informe o UUID da conta destinatária."); return; }
    const scope = auth.state.cacheScope;
    if (!scope) { setError("Sessão indisponível. Entre novamente."); return; }
    try {
      const link = await auth.issueAdminActivation(id);
      if (alive.current) setResult({ ...link, scope });
    } catch { if (alive.current) setError("Não foi possível emitir o link. Confirme a conta, empresa e permissões no ambiente DEV."); }
  }
  return <AuthShell badge="Administração DEV" title="Emitir link de ativação" subtitle="A conta destinatária deve pertencer à sua empresa e ainda não ter credenciais.">
    <form onSubmit={submit} className="space-y-4" autoComplete="off">
      <label className="block">UUID da conta do destinatário<input className="block w-full rounded border p-2" value={target} disabled={auth.busy} onChange={event => { setResult(null); setTarget(event.target.value); }} required /></label>
      <p className="text-sm">Confirme a identidade e o ID antes de emitir. A entrega é manual; nenhum envio será feito pela aplicação.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={auth.busy}>Gerar link</Button>
      {result && result.scope === auth.state.cacheScope && Date.parse(result.expiresAt) > Date.now() && <div className="space-y-2"><label className="block">Link sigiloso para o destinatário<input className="block w-full rounded border p-2" readOnly value={result.activationUrl} onFocus={event => event.currentTarget.select()} /></label><p className="text-sm">Expira em {new Date(result.expiresAt).toLocaleString("pt-BR")}. Copie somente para um canal seguro e confirmado.</p><Button type="button" variant="outline" onClick={() => setResult(null)}>Ocultar link</Button></div>}
      <p><Link to="/pdv/clientes/busca">Voltar</Link></p>
    </form>
  </AuthShell>;
}
