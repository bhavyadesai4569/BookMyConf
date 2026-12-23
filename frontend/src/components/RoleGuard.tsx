"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { AuthMeResponse, fetchMe, getRoleHome, UserRole } from "@/lib/auth";

interface RoleGuardProps {
  allowedRoles: UserRole[];
  children: (session: AuthMeResponse) => ReactNode;
}

export default function RoleGuard({ allowedRoles, children }: RoleGuardProps) {
  const router = useRouter();
  const [session, setSession] = useState<AuthMeResponse | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "forbidden" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    let cancelled = false;

    fetchMe()
      .then((me) => {
        if (cancelled) return;
        if (!me) {
          router.replace("/login");
          return;
        }
        setSession(me);
        if (!allowedRoles.includes(me.user.role)) {
          setStatus("forbidden");
          return;
        }
        setStatus("ok");
      })
      .catch(() => {
        if (cancelled) return;
        setErrorMessage("Could not reach the backend API. Please ensure the server is running.");
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [allowedRoles, router]);

  if (status === "loading") {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <p className="text-sm text-slate-600">Checking your session...</p>
      </main>
    );
  }

  if (status === "error") {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-red-200 rounded-xl p-6 text-center space-y-3">
          <h1 className="text-lg font-semibold text-red-800">Connection Error</h1>
          <p className="text-sm text-slate-600">{errorMessage}</p>
          <Link
            href="/login"
            className="inline-block text-sm font-medium text-blue-600 hover:underline"
          >
            Go to Login
          </Link>
        </div>
      </main>
    );
  }

  if (status === "forbidden" && session) {
    const home = getRoleHome(session.user.role);
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center space-y-4 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">Access Restricted</h1>
          <p className="text-sm text-slate-600">
            Your current role does not have permission to view this page.
          </p>
          <Link
            href={home}
            className="inline-block bg-slate-900 text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-slate-800 transition"
          >
            Return to Your Dashboard
          </Link>
        </div>
      </main>
    );
  }

  if (!session) {
    return null;
  }

  return <>{children(session)}</>;
}
