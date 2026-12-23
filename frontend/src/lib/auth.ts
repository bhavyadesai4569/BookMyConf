export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

export type UserRole = "employee" | "delegate" | "admin";
export type AuthProvider = "local" | "google" | "microsoft";

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  username: string | null;
  auth_provider: AuthProvider;
  role: UserRole;
  is_active: boolean;
}

export interface AuthMeResponse {
  user: AuthUser;
  csrf_token: string;
}

export interface AuthProvidersResponse {
  google: boolean;
  microsoft: boolean;
  allowed_domain: string;
}

export function getRoleHome(role: UserRole): string {
  if (role === "admin") return "/admin";
  if (role === "delegate") return "/delegate";
  return "/";
}

export function formatRoleLabel(role: UserRole): string {
  if (role === "admin") return "Admin";
  if (role === "delegate") return "Delegate";
  return "Employee";
}

export async function fetchMe(): Promise<AuthMeResponse | null> {
  const res = await fetch(`${API_URL}/auth/me`, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });
  if (res.status === 401) {
    return null;
  }
  if (!res.ok) {
    throw new Error("Could not verify authentication status.");
  }
  return (await res.json()) as AuthMeResponse;
}

export async function logoutUser(csrfToken: string): Promise<void> {
  await fetch(`${API_URL}/auth/logout`, {
    method: "POST",
    credentials: "include",
    headers: {
      "X-CSRF-Token": csrfToken,
    },
  });
}
