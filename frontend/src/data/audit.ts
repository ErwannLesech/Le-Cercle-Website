import { api } from "./http";

/** Journal d'audit : cf. backend/app/services/audit.py. */
export type AuditEntry = {
  id: string;
  created_at: string;
  actor_label: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  entity_label: string | null;
  /** {champ: {avant, apres}} : seulement les champs modifiés. */
  changes: Record<string, { avant: unknown; apres: unknown }>;
};
export type AuditPage = { items: AuditEntry[]; total: number; page_size: number; retention_days: number };

export type AuditQuery = { q: string; entityType: string; action: string; page: number };

export const adminListAudit = ({ q, entityType, action, page }: AuditQuery) => {
  const params = new URLSearchParams({ page: String(page) });
  if (q) params.set("q", q);
  if (entityType) params.set("entity_type", entityType);
  if (action) params.set("action", action);
  return api<AuditPage>(`/api/admin/audit?${params}`);
};

export const ENTITY_LABEL: Record<string, string> = {
  team: "Équipe",
  player: "Joueur",
  riot_account: "Compte Riot",
  permissions: "Permissions",
  post: "Actualité",
};

export const ACTION_LABEL: Record<string, string> = {
  create: "Création",
  update: "Modification",
  delete: "Suppression",
  link: "Rattachement",
  unlink: "Détachement",
  roles: "Rôles",
  admin: "Statut d’administrateur",
  approve: "Validation",
  reject: "Refus",
};

export const ACTOR_ROLE_LABEL: Record<string, string> = {
  admin: "Administrateur",
  player: "Joueur, sur son propre compte",
  bot: "Bot Discord",
  editor: "Rédacteur",
  manager: "Manager général",
  team_manager: "Manager d’équipe",
};

export const FIELD_LABEL: Record<string, string> = {
  name: "Nom",
  slug: "Adresse",
  game: "Jeu",
  division: "Division",
  tagline: "Devise",
  tagline_en: "Devise (EN)",
  logo_url: "Logo",
  banner_url: "Bandeau",
  description: "Présentation",
  description_en: "Présentation (EN)",
  color: "Couleur",
  founded_on: "Fondée le",
  sort_order: "Ordre",
  is_visible: "Visible",
  chronologie: "Chronologie",
  handle: "Pseudo",
  discord_id: "Discord",
  team_name: "Équipes",
  position: "Poste",
  is_substitute: "Remplaçant",
  avatar_url: "Avatar",
  country: "Pays",
  quote: "Phrase signature",
  quote_en: "Phrase signature (EN)",
  signature_champions: "Champions fétiches",
  highlight: "Moment marquant",
  highlight_en: "Moment marquant (EN)",
  arrival: "Arrivée au Cercle",
  arrival_en: "Arrivée au Cercle (EN)",
  socials: "Réseaux",
  joined_on: "Arrivée le",
  is_global_staff: "Staff global",
  is_approved: "Certifié",
  is_locked: "Fiche verrouillée",
  display_name: "Nom affiché",
  player_handle: "Joueur rattaché",
  joueur: "Joueur rattaché",
  is_main: "Compte principal",
  is_verified: "Vérifié",
  roles: "Rôles",
  is_admin: "Administrateur",
  review_status: "Modération",
  review_note: "Motif du refus",
};
