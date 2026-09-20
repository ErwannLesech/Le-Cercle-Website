import { api } from "./http";

/*
  Rôles du formulaire de recrutement. Aligné sur APPLICATION_ROLES côté backend
  (app/models/application.py) et sur la contrainte CHECK de `applications.role_sought` :
  c'est ici, à un seul endroit du frontend, que se modifie la liste. L'ordre est celui
  de l'affichage. Les libellés bilingues sont dans i18n/translations.ts (recruitment.roles).
  « coach » = poste à pourvoir dans la structure, pas le service de coaching payant (Lot 2).
*/
export const ROLE_KEYS = [
  "player",
  "coach",
  "analyst",
  "manager",
  "staff",
  "community_manager",
  "creator",
  "design_video",
  "other",
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

/** Rôles pour lesquels le lien est indispensable (OP.GG du joueur, chaîne du créateur). */
export const LINK_REQUIRED_ROLES: readonly RoleKey[] = ["player", "creator"];

/**
 * Nature du lien demandé, qui détermine son intitulé et son aide (translations :
 * recruitment.links) : profil de jeu, chaîne de diffusion, réalisations, ou lien libre.
 */
export type LinkKind = "opgg" | "channel" | "work" | "other";
export const LINK_KIND: Record<RoleKey, LinkKind> = {
  player: "opgg",
  creator: "channel",
  coach: "work",
  analyst: "work",
  design_video: "work",
  manager: "other",
  staff: "other",
  community_manager: "other",
  other: "other",
};

/**
 * Durée de conservation annoncée au candidat. Doit rester alignée sur
 * APPLICATION_RETENTION_DAYS côté backend (365 jours par défaut) : point encore
 * ouvert avec le client (DAT §4.1.6 / §10).
 */
export const RETENTION_MONTHS = 12;

/** Mêmes bornes que le backend (app/models/application.py). */
export const LIMITS = {
  handle: { min: 2, max: 60 },
  contact: { min: 3, max: 200 },
  motivation: { min: 20, max: 2000 },
  link: { max: 500 },
} as const;

export type ApplicationInput = {
  role_sought: RoleKey;
  handle: string;
  contact: string;
  motivation: string;
  link: string | null;
  consent: boolean;
  /** Piège à robots : toujours vide pour un humain (champ invisible). */
  website: string;
};

export const submitApplication = (input: ApplicationInput) =>
  api<{ received: boolean }>("/api/applications", { method: "POST", json: input });
