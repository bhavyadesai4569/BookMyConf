"use client";

import { useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";
import RoleGuard from "@/components/RoleGuard";
import { API_URL, AuthUser, formatRoleLabel, UserRole } from "@/lib/auth";

const ALLOWED_ROLES: UserRole[] = ["admin"];

interface AdminUserSummary {
  id: number;
  name: string;
  email: string;
  username: string | null;
  auth_provider: string;
  role: UserRole;
  is_active: boolean;
}

interface AdminOverview {
  user_count: number;
  active_room_count: number;
  booking_count: number;
  active_session_count: number;
  users: AdminUserSummary[];
}

function AdminContent({
  user,
  csrfToken,
}: {
  user: AuthUser;
  csrfToken: string;
}) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/admin/overview`, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to load admin overview.");
        return (await res.json()) as AdminOverview;
      })
      .then((overview) => {
        if (!cancelled) setData(overview);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load admin overview.");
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
          <h1 className="text-2xl font-bold tracking-tight">Admin Dashboard</h1>
          <p className="text-sm text-slate-600">
            Super Admin view. Room/Delegate management and activity logs will be added in
            subsequent sprints.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg text-sm bg-red-50 text-red-800 border border-red-200">
            {error}
          </div>
        )}

        <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p className="text-xs text-slate-500">Total Users</p>
            <p className="text-2xl font-bold mt-1">{data ? data.user_count : "–"}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p className="text-xs text-slate-500">Active Rooms</p>
            <p className="text-2xl font-bold mt-1">
              {data ? data.active_room_count : "–"}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p className="text-xs text-slate-500">Total Bookings</p>
            <p className="text-2xl font-bold mt-1">{data ? data.booking_count : "–"}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p className="text-xs text-slate-500">Active Sessions</p>
            <p className="text-2xl font-bold mt-1">
              {data ? data.active_session_count : "–"}
            </p>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-lg font-semibold">Registered Users</h2>
          </div>

          {!data ? (
            <p className="p-6 text-sm text-slate-500">Loading users...</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                  <tr>
                    <th className="px-6 py-3">Name</th>
                    <th className="px-6 py-3">Email / Username</th>
                    <th className="px-6 py-3">Provider</th>
                    <th className="px-6 py-3">Role</th>
                    <th className="px-6 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {data.users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-6 py-3 font-medium">{u.name}</td>
                      <td className="px-6 py-3 text-slate-600">
                        {u.email}
                        {u.username ? ` (${u.username})` : ""}
                      </td>
                      <td className="px-6 py-3 capitalize text-slate-600">
                        {u.auth_provider}
                      </td>
                      <td className="px-6 py-3">{formatRoleLabel(u.role)}</td>
                      <td className="px-6 py-3">
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                            u.is_active
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {u.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default function AdminPage() {
  return (
    <RoleGuard allowedRoles={ALLOWED_ROLES}>
      {({ user, csrf_token }) => (
        <AdminContent user={user} csrfToken={csrf_token} />
      )}
    </RoleGuard>
  );
}
