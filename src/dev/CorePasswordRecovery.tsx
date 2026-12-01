import { useRef, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { useCoreAuth } from "./CoreAuthProvider";
import { coreManualRecoveryEnabled } from "./coreDevMode";

const validPassword = (value: string) => value.length >= 12 && value.length <= 128 &&
  /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value);

export function CoreForgotPassword() {
  return <AuthShell badge="Recuperação DEV" title="Recuperação de acesso" subtitle="A entrega automática de instruções ainda não está disponível neste ambiente.">
    <div className="space-y-4">
      <p>Procure o administrador pelo canal já confirmado para obter orientação. Esta tela não envia mensagens nem solicita tokens.</p>
      {coreManualRecoveryEnabled() && <Button asChild variant="outline" className="w-full"><Link to="/reset-password">Usar token recebido por canal autorizado</Link></Button>}
      <Button asChild variant="ghost" className="w-full"><Link to="/login">Voltar ao login</Link></Button>
    </div>
  </AuthShell>;
}

export function CorePasswordRecovery() {
  const auth = useCoreAuth();
  const tokenInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const confirmationInput = useRef<HTMLInputElement>(null);
  const submitted = useRef(false);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!coreManualRecoveryEnabled()) return <main role="alert">Recuperação manual indisponível neste ambiente.</main>;
  if (attempted && auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  if (attempted && auth.state.phase === "authenticated") return <Navigate to="/" replace />;
  if (auth.state.phase !== "signed_out") return <main role="alert">Encerre a sessão e use uma janela DEV separada para recuperar outra conta.</main>;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitted.current || auth.busy) return;
    const token = tokenInput.current?.value.trim() || "";
    const password = passwordInput.current?.value || "";
    const confirmation = confirmationInput.current?.value || "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) { setError("Token inválido. Confira o valor recebido pelo canal autorizado."); return; }
    if (!validPassword(password) || password !== confirmation) {
      setError("Use 12 a 128 caracteres, incluindo maiúscula, minúscula, número e símbolo; confirme a mesma senha.");
      return;
    }
    // Remove credentials from the DOM before sending. An uncertain response can
    // mean the token was consumed, so no automatic retry or reuse is allowed.
    if (tokenInput.current) tokenInput.current.value = "";
    if (passwordInput.current) passwordInput.current.value = "";
    if (confirmationInput.current) confirmationInput.current.value = "";
    submitted.current = true;
    setAttempted(true);
    setError(null);
    try { await auth.resetPassword(token, password); }
    catch { setError("Não foi possível confirmar a recuperação. Peça novo token: a tentativa anterior pode ter sido consumida."); }
  }

  return <AuthShell badge="Recuperação DEV" title="Defina uma nova senha" subtitle="Use uma janela DEV separada. A recuperação pode iniciar uma sessão para a conta correspondente.">
    <form onSubmit={submit} className="space-y-4" autoComplete="off">
      <p className="text-sm">Informe somente um token recebido por canal autorizado. Não cole um link.</p>
      <label className="block">Token de uso único<input ref={tokenInput} className="block w-full rounded border p-2" type="password" autoComplete="off" spellCheck={false} maxLength={43} required disabled={auth.busy || submitted.current} /></label>
      <p className="text-sm">Senha: 12 a 128 caracteres, com maiúscula, minúscula, número e símbolo.</p>
      <label className="block">Nova senha<input ref={passwordInput} className="block w-full rounded border p-2" type="password" autoComplete="new-password" minLength={12} maxLength={128} required disabled={auth.busy || submitted.current} /></label>
      <label className="block">Confirme a senha<input ref={confirmationInput} className="block w-full rounded border p-2" type="password" autoComplete="new-password" minLength={12} maxLength={128} required disabled={auth.busy || submitted.current} /></label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={auth.busy || submitted.current}>Redefinir senha</Button>
      <p><Link to="/login">Voltar ao login</Link></p>
    </form>
  </AuthShell>;
}
