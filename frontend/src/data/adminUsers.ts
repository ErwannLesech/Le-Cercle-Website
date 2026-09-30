import { api } from "./http";

/** Rôles d'administration et permissions : cf. backend/app/core/permissions.py. */
export type Role = { key: string; label: string; description: string; permissions: string[] };

/**
 * Une personne = un Discord : son compte du site et sa fiche joueur sont deux facettes
 * du même identifiant. Les rôles sont portés par la fiche (créée au besoin).
 */
export type Person = {
  discord_id: string;
  name: string;
  team_name: string | null;
  is_admin: boolean;
  has_account: boolean;
  roles: string[];
};
export type PermissionsPage = { roles: Role[]; people: Person[] };

export const adminListRoles = () => api<PermissionsPage>("/api/admin/roles");
export const adminSearchPeople = (query: string) =>
  api<Person[]>(`/api/admin/people?q=${encodeURIComponent(query)}`);
export const adminSetPersonRoles = (discordId: string, roles: string[]) =>
  api<Person>(`/api/admin/people/${discordId}/roles`, { method: "PUT", json: { roles } });
