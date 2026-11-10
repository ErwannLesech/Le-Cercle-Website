import { ApiError, api } from "./http";

export type SessionUser = {
  id: string;
  display_name: string;
  avatar_url: string | null;
  banner_url: string | null;
  is_admin: boolean;
  /** Rôles d'administration (rédacteur, manager…) et permissions effectives. */
  admin_roles: string[];
  permissions: string[];
  /** Fiche joueur certifiée : peut écrire des actualités (modérées avant publication). */
  can_contribute: boolean;
  locale: "fr" | "en";
  theme: "light" | "dark";
  /** Coaching visible pour ce compte (ouvert au public, ou bêta privée). */
  coaching_access?: boolean;
  /** Profil de coach existant (ouvre l'espace coach). */
  is_coach?: boolean;
};

/** Compte connecté, ou null pour un visiteur. */
export const fetchMe = () => api<{ user: SessionUser | null }>("/api/auth/me").then((r) => r.user);
export const logoutRequest = () => api<void>("/api/auth/logout", { method: "POST" });

/*
  Connexion et inscription ne sont plus deux chemins choisis avant de partir vers
  Discord : un seul bouton, dans les deux cas. Le backend découvre lui-même, une
  fois de retour, si le compte existe déjà (connexion immédiate) ou non (page de
  confirmation RGPD avant de le créer, cf. `PendingSignup` ci-dessous). Ces
  adresses sont toujours des navigations complètes, jamais un fetch : le
  navigateur part vers Discord (ou vers une redirection du backend) et revient.
*/

/** Démarre la connexion/inscription Discord. */
export function discordLoginUrl(next?: string | null): string {
  const params = new URLSearchParams();
  if (next) params.set("next", next);
  const query = params.toString();
  return query ? `/api/auth/discord/login?${query}` : "/api/auth/discord/login";
}

/** À n'atteindre qu'après avoir coché la case de consentement : crée le compte. */
export const completeSignupUrl = "/api/auth/discord/complete-signup";

export type PendingSignup = { display_name: string; avatar_url: string | null };

/**
 * Profil Discord en attente de confirmation (page `/connexion?pending=1`), ou
 * `null` si rien n'est en attente ou que ça a expiré (10 min) : on invite alors
 * à recommencer depuis le début plutôt que d'afficher une confirmation creuse.
 */
export async function fetchPendingSignup(): Promise<PendingSignup | null> {
  try {
    return await api<PendingSignup>("/api/auth/discord/pending");
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
