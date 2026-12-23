"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { AuthUser, formatRoleLabel, logoutUser } from "@/lib/auth";

interface AppHeaderProps {
  user: AuthUser;
  csrfToken: string;
}

export default function AppHeader({ user, csrfToken }: AppHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  const navItems: { href: string; label: string }[] = [
    { href: "/", label: "Book Room" },
  ];

  // FR-06: Employees must not see Admin or Delegate views
  if (user.role === "delegate" || user.role === "admin") {
    navItems.push({ href: "/delegate", label: "Delegate" });
  }
  if (user.role === "admin") {
    navItems.push({ href: "/admin", label: "Admin" });
  }

  const badgeStyles =
    user.role === "admin"
      ? "bg-purple-100 text-purple-800"
      : user.role === "delegate"
      ? "bg-amber-100 text-amber-800"
      : "bg-blue-100 text-blue-800";

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logoutUser(csrfToken);
    } finally {
      router.replace("/login");
    }
  };

  return (
    <header className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 shadow-sm flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-6">
        <div>
          <span className="text-lg font-bold tracking-tight text-slate-900">
            BookMyConf
          </span>
        </div>

        <nav className="flex items-center gap-1" aria-label="Main navigation">
          {navItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                  active
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex items-center gap-3">
        <div className="text-right">
          <p className="text-sm font-medium text-slate-900 leading-tight">
            {user.name}
          </p>
          <p className="text-xs text-slate-500 leading-tight">{user.email}</p>
        </div>

        <span
          className={`text-xs font-semibold px-2.5 py-1 rounded-full ${badgeStyles}`}
        >
          {formatRoleLabel(user.role)}
        </span>

        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="text-sm font-medium px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition"
        >
          {loggingOut ? "Signing out..." : "Logout"}
        </button>
      </div>
    </header>
  );
}
