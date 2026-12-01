import { useState } from "react";
import { Navigate } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { AuthShell } from "@/components/auth/AuthShell";
import { MfaCodeInput } from "@/components/auth/MfaCodeInput";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useCoreAuth } from "./CoreAuthProvider";

export default function CoreMfa() {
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
