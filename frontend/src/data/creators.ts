import type { Locale } from "@/i18n/translations";
import { api } from "./http";

/**
 * Réseaux (hors Twitch) qu'un créateur peut renseigner, dans l'ordre d'affichage. Point
 * isolé : à garder aligné sur SOCIAL_NETWORKS côté backend (app/models/creator.py) ; les
 * libellés servent à l'administration et aux lecteurs d'écran, les icônes sont dans
 * components/creators/CreatorCards.tsx.
 */
export const SOCIAL_NETWORKS = ["youtube", "x", "instagram", "tiktok", "discord", "website"] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];

export const SOCIAL_LABEL: Record<SocialNetwork, string> = {
  youtube: "YouTube",
  x: "X",
  instagram: "Instagram",
  tiktok: "TikTok",
  discord: "Discord",
  website: "Site web",
};

/** Créateur tel qu'affiché sur le site. Les noms suivent l'API (snake_case). */
export type Creator = {
  id: string;
  handle: string;
  twitch_login: string;
  avatar_url: string | null;
  game: string | null;
  role: string | null;
  role_en: string | null;
  description: string | null;
  description_en: string | null;
  socials: Partial<Record<SocialNetwork, string>>;
  is_live: boolean;
};
export type CreatorAdmin = Creator & {
  sort_order: number;
  is_visible: boolean;
  /** La chaîne est abonnée aux événements Twitch : le badge « En direct » se met à jour seul. */
  twitch_tracking: boolean;
  created_at: string;
};

/** Fiche envoyée à la création / modification. */
export type CreatorInput = Omit<CreatorAdmin, "id" | "is_live" | "twitch_tracking" | "created_at">;

/** Adresse publique de la chaîne, dérivée de son identifiant. */
export const twitchUrl = (login: string) => `https://www.twitch.tv/${login}`;

/** Spécialité et présentation à afficher selon la langue active : repli sur le FR si la version anglaise est vide. */
export const localizedCreator = (
  creator: Pick<Creator, "role" | "role_en" | "description" | "description_en">,
  locale: Locale,
) => ({
  role: (locale === "en" && creator.role_en) || creator.role,
  description: (locale === "en" && creator.description_en) || creator.description,
});

/** Autres réseaux renseignés, dans l'ordre d'affichage (jamais celui de la saisie). */
export const socialLinks = (creator: Pick<Creator, "socials">) =>
  SOCIAL_NETWORKS.flatMap((network) => {
    const url = creator.socials[network];
    return url ? [{ network, url }] : [];
  });

// --- Lecture publique ---
export const listCreators = () => api<Creator[]>("/api/creators");

// --- Administration ---
export const adminListCreators = () => api<CreatorAdmin[]>("/api/admin/creators");
export const adminGetCreator = (id: string) => api<CreatorAdmin>(`/api/admin/creators/${id}`);
export const adminCreateCreator = (input: CreatorInput) =>
  api<CreatorAdmin>("/api/admin/creators", { method: "POST", json: input });
export const adminUpdateCreator = (id: string, input: CreatorInput) =>
  api<CreatorAdmin>(`/api/admin/creators/${id}`, { method: "PUT", json: input });
export const adminDeleteCreator = (id: string) => api<void>(`/api/admin/creators/${id}`, { method: "DELETE" });
export const adminSetCreatorLive = (id: string, is_live: boolean) =>
  api<CreatorAdmin>(`/api/admin/creators/${id}/live`, { method: "PUT", json: { is_live } });
export const adminSyncCreatorTwitch = (id: string) =>
  api<CreatorAdmin>(`/api/admin/creators/${id}/twitch-sync`, { method: "POST" });
