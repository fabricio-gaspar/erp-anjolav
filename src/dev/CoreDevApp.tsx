import { useState } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import { MfaCodeInput } from "@/components/auth/MfaCodeInput";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CoreAuthProvider, useCoreAuth } from "./CoreAuthProvider";
import CorePdvCustomerSearch from "./CorePdvCustomerSearch";
import CorePdv from "./CorePdv";
import CoreCustomerDirectory from "./CoreCustomerDirectory";
import { coreAdminActivationEnabled, coreDevOrigin, coreFilesEnabled } from "./coreDevMode";
import CoreOrderAttachments from "./CoreOrderAttachments";
import { CoreAdminActivationConsume, CoreAdminActivationIssue } from "./CoreAdminActivation";
import type { ActivationSecret } from "./adminActivationFragment";

function CoreLogin() {
  const auth = useCoreAuth();
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  if (auth.state.phase === "authenticated") return <Navigate to="/" replace />;
  return <LoginForm
    signIn={async (login, password) => {
      try { await auth.login(login, password); return { error: null }; }
      catch (error) { return { error: error instanceof Error ? error : new Error("Acesso indisponível.") }; }
    }}
    navigateOnSuccess={false}
    showDevLink={false}
    notice={auth.notice}
    onRestore={auth.refresh}
  />;
}

function CoreMfa() {
  const auth = useCoreAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (auth.state.phase === "signed_out") return <Navigate to="/login" replace />;
  if (auth.state.phase === "authenticated") return <Navigate to="/" replace />;
  const challenge = auth.state.challenge;
  if (!challenge) return <Navigate to="/login" replace />;
  return <AuthShell badge="Verificação adicional" title="Confirme que é você" subtitle="Use seu aplicativo autenticador para concluir o acesso.">
    <div className="space-y-5">
      {error && <Alert variant="destructive"><AlertTitle>Não foi possível confirmar</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
      {challenge.needsEnrollment ? <Button className="w-full" disabled={auth.busy} onClick={async () => {
        setError(null);
        try { await auth.enroll(); } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível configurar o autenticador."); }
      }}>Configurar aplicativo autenticador</Button> : <>
        {challenge.uri && challenge.secret && <div className="space-y-3 rounded-xl border p-4 text-center">
          <p className="text-sm font-semibold">Leia o QR code no autenticador</p>
          <div className="mx-auto w-fit rounded-xl bg-white p-3"><QRCodeSVG value={challenge.uri} size={180} level="M" /></div>
          <p className="text-xs text-muted-foreground">Ou informe esta chave manualmente:</p>
          <code className="break-all text-xs">{challenge.secret}</code>
        </div>}
        <p className="text-center text-sm">Digite o código do autenticador.</p>
        <MfaCodeInput value={code} onChange={setCode} disabled={auth.busy} autoFocus />
        <Button className="w-full" disabled={auth.busy || code.length !== 6} onClick={async () => {
          setError(null);
          try { await auth.verify(code); }
          catch (caught) { setError(caught instanceof Error ? caught.message : "Código inválido ou expirado."); }
          finally { setCode(""); }
        }}>Confirmar e continuar</Button>
      </>}
      <Button variant="ghost" className="w-full" disabled={auth.busy} onClick={() => auth.cancelChallenge()}>Voltar ao login</Button>
    </div>
  </AuthShell>;
}

function CoreEntry() {
  const auth = useCoreAuth();
  if (auth.state.phase === "signed_out") return <Navigate to="/login" replace />;
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  return <Navigate to={import.meta.env.VITE_DEV_PDV === "core" ? "/pdv/dev" : coreFilesEnabled() ? "/dev/anexos" : "/pdv/clientes/busca"} replace />;
}

function CoreProtectedRoute() {
  const auth = useCoreAuth();
  const [error, setError] = useState<string | null>(null);
  if (auth.state.phase === "signed_out") return <Navigate to="/login" replace />;
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace />;
  return <AuthShell badge="Acesso DEV" title="Acesso operacional indisponível" subtitle="Sua autenticação foi confirmada, mas os módulos do ERP ainda não foram migrados para esta sessão.">
    <div className="space-y-4">
      <Alert><AlertTitle>Área ainda não migrada</AlertTitle><AlertDescription>As demais permissões, dados e operações desta área ainda dependem do Supabase. O acesso permanece bloqueado neste modo.</AlertDescription></Alert>
      <Button asChild variant="outline" className="w-full"><Link to="/pdv/clientes/busca">Buscar clientes no PDV</Link></Button>
      {import.meta.env.VITE_DEV_CUSTOMERS === "core" && <Button asChild variant="outline" className="w-full"><Link to="/pdv/domestico/clientes">Consultar clientes</Link></Button>}
      {import.meta.env.VITE_DEV_PDV === "core" && <Button asChild variant="outline" className="w-full"><Link to="/pdv/dev">Abrir PDV DEV</Link></Button>}
      {coreFilesEnabled() && <Button asChild variant="outline" className="w-full"><Link to="/dev/anexos">Consultar anexos</Link></Button>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button className="w-full" disabled={auth.busy} onClick={async () => {
        setError(null);
        try { await auth.logout(); } catch { setError("Não foi possível confirmar o encerramento da sessão no servidor."); }
      }}>Sair</Button>
    </div>
  </AuthShell>;
}

function CoreForgotPassword() {
  const auth = useCoreAuth();
  return <ForgotPasswordForm coreMode resetPassword={async (login) => {
    try { await auth.requestPasswordReset(login); return { error: null }; }
    catch (error) { return { error: error instanceof Error ? error : new Error("Serviço indisponível.") }; }
  }} />;
}

export default function CoreDevApp({ activationSecret }: { activationSecret: ActivationSecret | null }) {
  try {
    const configured = coreDevOrigin();
    return <CoreAuthProvider origin={configured}><BrowserRouter><Routes>
      <Route path="/login" element={<CoreLogin />} />
      <Route path="/login/central" element={<CoreLogin />} />
      <Route path="/login/pdv" element={<CoreLogin />} />
      <Route path="/mfa" element={<CoreMfa />} />
      {coreAdminActivationEnabled() && <Route path="/ativacao-admin" element={<CoreAdminActivationConsume secret={activationSecret} />} />}
      {coreAdminActivationEnabled() && <Route path="/admin/ativacoes" element={<CoreAdminActivationIssue />} />}
      <Route path="/forgot-password" element={<CoreForgotPassword />} />
      <Route path="/" element={<CoreEntry />} />
      <Route path="/pdv/clientes/busca" element={<CorePdvCustomerSearch />} />
      {coreFilesEnabled() && <Route path="/dev/anexos" element={<CoreOrderAttachments />} />}
      {import.meta.env.VITE_DEV_CUSTOMERS === "core" && <Route path="/pdv/domestico/clientes" element={<CoreCustomerDirectory area="residencial" />} />}
      {import.meta.env.VITE_DEV_CUSTOMERS === "core" && <Route path="/pdv/industrial/clientes" element={<CoreCustomerDirectory area="industrial" />} />}
      {import.meta.env.VITE_DEV_PDV === "core" && <Route path="/pdv/dev" element={<CorePdv />} />}
      <Route path="*" element={<CoreProtectedRoute />} />
    </Routes></BrowserRouter></CoreAuthProvider>;
  } catch (error) {
    return <main className="p-6" role="alert">{error instanceof Error ? error.message : "Configuração inválida."}</main>;
  }
}
