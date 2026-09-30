import { api } from "./http";
import type { SessionUser } from "./auth";

/** Rôles d'administration et permissions : cf. backend/app/core/permissions.py. */
export type Role = { key: string; label: string; description: string; permissions: string[] };
export type AdminUser = SessionUser & { discord_id: string };
/** Fiche joueur liée à un Discord : reçoit des rôles même sans compte du site. */
export type LinkedPlayer = {
  id: string;
  handle: string;
  discord_id: string;
  team_name: string | null;
  admin_roles: string[];
  has_account: boolean;
};
export type PermissionsPage = { roles: Role[]; users: AdminUser[]; players: LinkedPlayer[] };

export const adminListRoles = () => api<PermissionsPage>("/api/admin/roles");
export const adminSetRoles = (userId: string, roles: string[]) =>
  api<AdminUser>(`/api/admin/users/${userId}/roles`, { method: "PUT", json: { roles } });
export const adminSetPlayerRoles = (playerId: string, roles: string[]) =>
  api<LinkedPlayer>(`/api/admin/players/${playerId}/roles`, { method: "PUT", json: { roles } });
