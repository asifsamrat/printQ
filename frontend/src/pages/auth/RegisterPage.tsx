import { Printer } from "lucide-react";
import { AuthCard } from "../../components/common/AuthCard";

export default function RegisterPage() {
  return (
    <AuthCard
      icon={<Printer size={28} strokeWidth={2.2} />}
      title="Welcome to PrintQ"
      subtitle="Queue documents remotely, track live print progress, and skip waiting in line"
      buttonLabel="Continue with Google"
      busyLabel="Signing in..."
      cancelErrorMessage="Sign-in popup was closed. Please try again."
      fallbackErrorMessage="Google sign-in failed. Please try again."
    />
  );
}
