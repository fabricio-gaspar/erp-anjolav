import { useAuth } from "@/contexts/AuthContext";
import { Navigate } from "react-router-dom";
import { LoginForm } from "@/components/auth/LoginForm";

export default function Login() {
  const { signIn, signOut, provider, authPhase, restoreSession } = useAuth();
  if (provider === "core" && authPhase === "invalid") return <main role="alert">Contexto de autenticação inválido. <button onClick={() => void signOut()}>Sair</button></main>;
  if (provider === "core" && authPhase === "challenge") return <Navigate to="/mfa" replace />;
  if (provider === "core" && authPhase === "authenticated") return <Navigate to="/" replace />;
  return <LoginForm signIn={signIn} navigateOnSuccess={provider !== "core"} showDevLink={provider !== "core"} onRestore={provider === "core" ? restoreSession : undefined} />;
}
