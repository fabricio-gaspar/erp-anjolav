import { useAuth } from "@/contexts/AuthContext";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";

export default function ForgotPassword() {
  const { resetPassword } = useAuth();
  return <ForgotPasswordForm resetPassword={resetPassword} />;
}
