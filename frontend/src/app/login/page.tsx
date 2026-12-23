"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useState } from "react";
import {
  API_URL,
  AuthMeResponse,
  AuthProvidersResponse,
  fetchMe,
  getRoleHome,
} from "@/lib/auth";

const ERROR_MESSAGES: Record<string, string> = {
  domain_not_allowed:
    "Sign-in rejected: only accounts from the configured company email domain are allowed.",
  email_unverified: "Your email address must be verified before signing in.",
  oauth_state_invalid: "Sign-in session expired or could not be verified. Please try again.",
  oauth_cancelled: "Sign-in was cancelled.",
  oauth_not_configured:
    "This OAuth provider is not configured yet. Add its Client ID and Secret in .env.",
  oauth_failed: "Could not complete sign-in with the identity provider. Please try again.",
  admin_account_oauth_blocked:
    "Admin accounts must sign in using the username and password form below.",
  account_provider_mismatch:
    "This email is already linked to a different sign-in provider.",
  account_inactive: "Your account is currently inactive. Contact the Admin.",
  rate_limited: "Too many sign-in attempts. Please wait a few minutes and try again.",
};

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryError = searchParams.get("error");

  const [providers, setProviders] = useState<AuthProvidersResponse | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    Promise.all([
      fetchMe().catch(() => null),
      fetch(`${API_URL}/auth/providers`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]).then(([me, providerData]) => {
      if (cancelled) return;
      if (me) {
        router.replace(getRoleHome(me.user.role));
        return;
      }
      setProviders(providerData as AuthProvidersResponse | null);
      setCheckingSession(false);
    });

    return () => {
      cancelled = true;
    };
  }, [router]);

  const handleAdminSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);

    try {
      const res = await fetch(`${API_URL}/auth/admin/login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(
          typeof data.detail === "string"
            ? data.detail
            : "Sign-in failed. Please check your credentials."
        );
        return;
      }

      const authData = data as AuthMeResponse;
      router.replace(getRoleHome(authData.user.role));
    } catch {
      setFormError("Network error while signing in.");
    } finally {
      setSubmitting(false);
    }
  };

  if (checkingSession) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <p className="text-sm text-slate-600">Loading sign-in...</p>
      </main>
    );
  }

  const displayedError =
    formError || (queryError ? ERROR_MESSAGES[queryError] || "Sign-in failed." : null);

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-8 space-y-6">
        <header className="text-center space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">BookMyConf</h1>
          <p className="text-sm text-slate-600">
            Sign in with your company account or Admin credentials.
          </p>
        </header>

        {displayedError && (
          <div
            role="alert"
            className="p-3 rounded-lg text-sm bg-red-50 text-red-800 border border-red-200"
          >
            {displayedError}
          </div>
        )}

        {/* Employee & Delegate OAuth Sign-In (FR-01, FR-02) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800">
              Employee &amp; Delegate Sign-In
            </h2>
            {providers?.allowed_domain && (
              <span className="text-xs text-slate-500">
                @{providers.allowed_domain} only
              </span>
            )}
          </div>

          <a
            href={providers?.google ? `${API_URL}/auth/google/login` : undefined}
            aria-disabled={!providers?.google}
            className={`w-full flex items-center justify-center gap-2 border rounded-lg py-2.5 text-sm font-medium transition ${
              providers?.google
                ? "border-slate-300 bg-white hover:bg-slate-50 text-slate-800"
                : "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed pointer-events-none"
            }`}
          >
            Continue with Google
          </a>

          <a
            href={providers?.microsoft ? `${API_URL}/auth/microsoft/login` : undefined}
            aria-disabled={!providers?.microsoft}
            className={`w-full flex items-center justify-center gap-2 border rounded-lg py-2.5 text-sm font-medium transition ${
              providers?.microsoft
                ? "border-slate-300 bg-white hover:bg-slate-50 text-slate-800"
                : "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed pointer-events-none"
            }`}
          >
            Continue with Microsoft
          </a>

          {providers && (!providers.google || !providers.microsoft) && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
              Unconfigured OAuth provider buttons are disabled until their Client ID
              and Secret are added to <code>.env</code> and the backend is restarted.
            </p>
          )}
        </section>

        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-200" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-white px-2 text-slate-400">or</span>
          </div>
        </div>

        {/* Admin Username & Password Sign-In (FR-03) */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-800">Admin Sign-In</h2>
          <form onSubmit={handleAdminSubmit} className="space-y-3">
            <div>
              <label htmlFor="admin-username" className="block text-sm font-medium mb-1">
                Username
              </label>
              <input
                id="admin-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                required
              />
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-sm font-medium mb-1">
                Password
              </label>
              <input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                required
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-medium py-2.5 rounded-lg transition"
            >
              {submitting ? "Signing in..." : "Sign in as Admin"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <p className="text-sm text-slate-600">Loading sign-in...</p>
        </main>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
