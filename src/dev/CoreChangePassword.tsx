import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCoreAuth } from "./CoreAuthProvider";

export default function CoreChangePassword() {
  const auth = useCoreAuth();
  const current = useRef<HTMLInputElement>(null);
  const next = useRef<HTMLInputElement>(null);
  const confirm = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || auth.busy) return;
    const oldPassword = current.current?.value || "";
    const password = next.current?.value || "";
    const confirmation = confirm.current?.value || "";
    if (!oldPassword) { setError("Informe sua senha atual."); return; }
    if (password.length < 12 || password.length > 128 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      setError("Use 12 a 128 caracteres, com maiúscula, minúscula, número e símbolo."); return;
    }
    if (password === oldPassword) { setError("Escolha uma senha diferente da atual."); return; }
    if (password !== confirmation) { setError("A confirmação não corresponde à nova senha."); return; }
    if (current.current) current.current.value = "";
    if (next.current) next.current.value = "";
    if (confirm.current) confirm.current.value = "";
    submitting.current = true;
    setError(""); setSuccess(false);
    try { await auth.changeOwnPassword(oldPassword, password); setSuccess(true); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível confirmar a alteração."); }
    finally { submitting.current = false; }
  }

  return <AuthShell badge="Conta DEV" title="Alterar minha senha" subtitle="Confirme sua senha atual e escolha uma nova senha.">
    <form className="space-y-4" onSubmit={event => void submit(event)}>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {success && <p role="status">Senha alterada. As demais sessões foram encerradas.</p>}
      <label className="block space-y-1">Senha atual<Input ref={current} type="password" autoComplete="current-password" maxLength={128} required disabled={auth.busy} /></label>
      <label className="block space-y-1">Nova senha<Input ref={next} type="password" autoComplete="new-password" minLength={12} maxLength={128} required disabled={auth.busy} /></label>
      <p className="text-xs text-muted-foreground">De 12 a 128 caracteres, com maiúscula, minúscula, número e símbolo.</p>
      <label className="block space-y-1">Confirmar nova senha<Input ref={confirm} type="password" autoComplete="new-password" minLength={12} maxLength={128} required disabled={auth.busy} /></label>
      <Button className="w-full" disabled={auth.busy}>Alterar senha</Button>
      <Button asChild variant="ghost" className="w-full"><Link to="/dev/inicio">Voltar</Link></Button>
    </form>
  </AuthShell>;
}
