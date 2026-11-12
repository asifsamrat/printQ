import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { GoogleLogin } from "@react-oauth/google";

import { useAuth } from "../../context/AuthContext";

export default function LoginPage() {
  const { login, loginWithGoogle } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      await login({ identifier, password });
      navigate("/", { replace: true });
    } catch {
      setError("Login failed. Please check your credentials.");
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
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-lg">
        <div className="mb-6 text-center">
          <h1 className="text-3xl font-bold text-primary-700">PrintQ</h1>
          <p className="mt-2 text-sm text-slate-500">
            Sign in to manage your printing queue.
          </p>
        </div>

        {/* Google One-Click Login */}
        <div className="mb-6 flex flex-col items-center justify-center">
          {import.meta.env.VITE_GOOGLE_CLIENT_ID &&
          import.meta.env.VITE_GOOGLE_CLIENT_ID !== "your-actual-client-id.apps.googleusercontent.com" ? (
            <div className="w-full flex justify-center">
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={() => setError("Google login failed or was closed.")}
                useOneTap
                theme="outline"
                size="large"
                shape="rectangular"
                text="signin_with"
                width="360"
              />
            </div>
          ) : (
            <div className="w-full rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
              <p className="font-semibold">Google Client ID required:</p>
              <p className="mt-1">
                Add your <code>VITE_GOOGLE_CLIENT_ID</code> in <code>frontend/.env</code> to enable Google One-Click sign-in. You can also sign in manually with email/password below.
              </p>
            </div>
          )}

          <div className="relative mt-6 flex w-full items-center justify-center">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200"></div>
            </div>
            <div className="relative bg-white px-3 text-xs uppercase text-slate-400">
              Or sign in with email/phone
            </div>
          </div>
        </div>

        {/* Manual Gmail / Phone & Password Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Gmail / Email or Phone
            </label>
            <input
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-4 py-2.5 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100 text-sm"
              placeholder="e.g. yourname@gmail.com or 017..."
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-4 py-2.5 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100 text-sm"
              placeholder="Enter your password"
            />
          </div>

          {error && <p className="text-sm font-medium text-red-600">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-primary-600 py-3 font-semibold text-white transition hover:bg-primary-700 disabled:opacity-60 shadow-sm"
          >
            {submitting ? "Signing in..." : "Sign in with Password"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Don't have an account?{" "}
          <Link
            to="/register"
            className="font-semibold text-primary-700 hover:underline"
          >
            Create account
          </Link>
        </p>
      </div>
    </div>
  );
}
