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

export type AuditActor = { actor_label: string; count: number };

/** `since` / `until` : jours « AAAA-MM-JJ » (inclus), tels que saisis dans un champ date. */
export type AuditQuery = {
  q: string;
  entityType: string;
  action: string;
  actor: string;
  since: string;
  until: string;
  page: number;
};

/** Minuit, heure locale, du jour saisi (ou du lendemain) : les bornes suivent le fuseau de l'administrateur. */
function localDay(day: string, offsetDays = 0): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date + offsetDays).toISOString();
}

export const adminListAudit = ({ q, entityType, action, actor, since, until, page }: AuditQuery) => {
  const params = new URLSearchParams({ page: String(page) });
  if (q) params.set("q", q);
  if (entityType) params.set("entity_type", entityType);
  if (action) params.set("action", action);
  if (actor) params.set("actor", actor);
  if (since) params.set("since", localDay(since));
  if (until) params.set("until", localDay(until, 1));
  return api<AuditPage>(`/api/admin/audit?${params}`);
};

export const adminListAuditActors = () => api<AuditActor[]>("/api/admin/audit/actors");

export const ENTITY_LABEL: Record<string, string> = {
  post: "Actualité",
  event: "Événement",
  partner: "Partenaire",
  creator: "Créateur",
  team: "Équipe",
  player: "Joueur",
  riot_account: "Compte Riot",
  permissions: "Permissions",
};

/** Choix « tout le contenu éditorial » du filtre : plusieurs types d'un coup (cf. backend, `entity_type`). */
export const CONTENT_SCOPE = "post,event,partner,creator";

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
  title: "Titre",
  title_en: "Titre (EN)",
  format: "Format",
  excerpt: "Extrait",
  excerpt_en: "Extrait (EN)",
  category: "Catégorie",
  category_en: "Catégorie (EN)",
  cover_url: "Image de couverture",
  video_url: "Vidéo",
  body: "Texte",
  body_en: "Texte (EN)",
  published_at: "Publication",
  type: "Type",
  summary: "Résumé",
  summary_en: "Résumé (EN)",
  location: "Lieu",
  prize: "Dotation",
  prize_en: "Dotation (EN)",
  starts_at: "Début",
  ends_at: "Fin",
  is_cancelled: "Annulé",
  registration_status: "Inscriptions",
  registration_url: "Lien d’inscription",
  stream_url: "Lien du stream",
  bracket_url: "Lien du tableau",
  rules: "Règlement",
  rules_en: "Règlement (EN)",
  rules_url: "Lien du règlement",
  rules_file_url: "Règlement (PDF)",
  is_featured: "Mis en avant",
  participants: "Équipes inscrites",
  is_published: "En ligne",
  phases: "Phases",
  podium: "Podium",
  visuels: "Visuels",
  matchs: "Matchs modifiés",
  tier: "Niveau",
  url: "Site",
  since_year: "Partenaire depuis",
  twitch_login: "Chaîne Twitch",
  role: "Spécialité",
  role_en: "Spécialité (EN)",
  is_live: "En direct",
};

/** Valeurs techniques lisibles (type d'événement, inscriptions, niveau de partenariat, format). */
export const VALUE_LABEL: Record<string, string> = {
  tournament: "Tournoi",
  internal: "Interne",
  contest: "Concours",
  community: "Communauté",
  soon: "Bientôt",
  open: "Ouvertes",
  closed: "Fermées",
  title: "Titre",
  official: "Officiel",
  supporter: "Supporter",
  article: "Article",
  video: "Vidéo",
  draft: "Brouillon",
  pending: "À confirmer",
  approved: "Validée",
  rejected: "Refusée",
};
