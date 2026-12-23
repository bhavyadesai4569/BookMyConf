"use client";

import { useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";
import RoleGuard from "@/components/RoleGuard";
import { API_URL, AuthUser, UserRole } from "@/lib/auth";

const ALLOWED_ROLES: UserRole[] = ["delegate", "admin"];

interface PendingBooking {
  id: number;
  room_name: string;
  start_time: string;
  end_time: string;
  attendee_count: number;
  purpose: string;
  status: string;
}

interface DelegateOverview {
  pending_count: number;
  pending_bookings: PendingBooking[];
}

function formatDateTimeIST(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
}

function DelegateContent({
  user,
  csrfToken,
}: {
  user: AuthUser;
  csrfToken: string;
}) {
  const [data, setData] = useState<DelegateOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/delegate/overview`, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to load delegate overview.");
        return (await res.json()) as DelegateOverview;
      })
      .then((overview) => {
        if (!cancelled) setData(overview);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load delegate overview.");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 p-6 md:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <AppHeader user={user} csrfToken={csrfToken} />

        <div>
          <h1 className="text-2xl font-bold tracking-tight">Delegate Dashboard</h1>
          <p className="text-sm text-slate-600">
            Protected view for Delegates and Admin. Approval actions will be added in
            the Approvals sprint.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg text-sm bg-red-50 text-red-800 border border-red-200">
            {error}
          </div>
        )}

        <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Pending Approval Requests</h2>
            <span className="text-xs font-semibold bg-amber-100 text-amber-800 px-2.5 py-1 rounded-full">
              {data ? `${data.pending_count} pending` : "Loading..."}
            </span>
          </div>

          {!data ? (
            <p className="text-sm text-slate-500">Loading requests...</p>
          ) : data.pending_bookings.length === 0 ? (
            <p className="text-sm text-slate-500">No pending approval bookings right now.</p>
          ) : (
            <ul className="space-y-3">
              {data.pending_bookings.map((b) => (
                <li
                  key={b.id}
                  className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-medium text-sm">
                      {b.purpose} · {b.room_name}
                    </p>
                    <p className="text-xs text-slate-600">
                      {formatDateTimeIST(b.start_time)} – {formatDateTimeIST(b.end_time)} ·{" "}
                      {b.attendee_count} attendees
                    </p>
                  </div>
                  <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-amber-100 text-amber-800">
                    {b.status.replace("_", " ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}

export default function DelegatePage() {
  return (
    <RoleGuard allowedRoles={ALLOWED_ROLES}>
      {({ user, csrf_token }) => (
        <DelegateContent user={user} csrfToken={csrf_token} />
      )}
    </RoleGuard>
  );
}
