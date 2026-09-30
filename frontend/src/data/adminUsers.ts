import { api } from "./http";
import type { SessionUser } from "./auth";

/** Rôles d'administration et permissions : cf. backend/app/core/permissions.py. */
export type Role = { key: string; label: string; description: string; permissions: string[] };
export type AdminUser = SessionUser & { discord_id: string };
export type PermissionsPage = { roles: Role[]; users: AdminUser[] };

export const adminListRoles = () => api<PermissionsPage>("/api/admin/roles");
export const adminSetRoles = (userId: string, roles: string[]) =>
  api<AdminUser>(`/api/admin/users/${userId}/roles`, { method: "PUT", json: { roles } });
