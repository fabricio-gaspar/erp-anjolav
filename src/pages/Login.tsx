import { useAuth } from "@/contexts/AuthContext";
import { LoginForm } from "@/components/auth/LoginForm";

export default function Login() {
  const { signIn } = useAuth();
  return <LoginForm signIn={signIn} />;
}
