import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { GoogleLogin } from "@react-oauth/google";

import { useAuth } from "../../context/AuthContext";

export default function RegisterPage() {
  const { register, loginWithGoogle } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      await register({
        name,
        email: email || undefined,
        phone: phone || undefined,
        password,
      });

      navigate("/login");
    } catch {
      setError("Registration failed. Please check your information.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSuccess(credentialResponse: any) {
    if (!credentialResponse.credential) {
      setError("Google authentication did not return a credential.");
      return;
    }

    try {
      setError("");
      setSubmitting(true);
      await loginWithGoogle(credentialResponse.credential);
      navigate("/", { replace: true });
    } catch (err: any) {
      console.error("Google sign in failed:", err);
      setError(
        err?.response?.data?.error || "Google sign in failed. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-8">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-lg">
        <h1 className="text-center text-3xl font-bold text-primary-700">
          Create account
        </h1>
        <p className="mb-6 mt-2 text-center text-sm text-slate-500">
          Join PrintQ and manage your print jobs.
        </p>

        {/* Google One-Click Sign Up */}
        <div className="mb-6 flex flex-col items-center justify-center">
          {import.meta.env.VITE_GOOGLE_CLIENT_ID &&
          import.meta.env.VITE_GOOGLE_CLIENT_ID !== "your-actual-client-id.apps.googleusercontent.com" ? (
            <div className="w-full flex justify-center">
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={() => setError("Google sign in failed or was closed.")}
                theme="outline"
                size="large"
                shape="rectangular"
                text="signup_with"
                width="360"
              />
            </div>
          ) : (
            <div className="w-full rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
              <p className="font-semibold">Google Client ID required:</p>
              <p className="mt-1">
                Add your <code>VITE_GOOGLE_CLIENT_ID</code> in <code>frontend/.env</code> to enable Google One-Click sign-up. You can also register manually below.
              </p>
            </div>
          )}

          <div className="relative mt-6 flex w-full items-center justify-center">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200"></div>
            </div>
            <div className="relative bg-white px-3 text-xs uppercase text-slate-400">
              Or register manually
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            minLength={2}
            maxLength={100}
            placeholder="Full name"
            className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-primary-500"
          />

          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Gmail / Email (optional if phone provided)"
            className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-primary-500"
          />

          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Phone (optional if email provided)"
            className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-primary-500"
          />

          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
            placeholder="Password (minimum 6 characters)"
            className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-primary-500"
          />

          {error && <p className="text-sm text-red-600">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-primary-600 py-3 font-semibold text-white hover:bg-primary-700 disabled:opacity-60"
          >
            {submitting ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Already registered?{" "}
          <Link
            to="/login"
            className="font-semibold text-primary-700 hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
