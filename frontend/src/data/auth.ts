import { api } from "./http";

export type SessionUser = {
  id: string;
  display_name: string;
  avatar_url: string | null;
  banner_url: string | null;
  is_admin: boolean;
  locale: "fr" | "en";
  theme: "light" | "dark";
};

/** Compte connecté, ou null pour un visiteur. */
export const fetchMe = () => api<{ user: SessionUser | null }>("/api/auth/me").then((r) => r.user);
export const logoutRequest = () => api<void>("/api/auth/logout", { method: "POST" });

/**
 * Adresse qui démarre la connexion Discord (navigation complète, pas un fetch :
 * le navigateur est redirigé vers Discord puis ramené sur le site).
 * `signup` crée le compte et suppose que les conditions ont été acceptées.
 */
export function discordLoginUrl(intent: "login" | "signup", next?: string | null): string {
  const params = new URLSearchParams({ intent });
  if (intent === "signup") params.set("terms", "1");
  if (next) params.set("next", next);
  return `/api/auth/discord/login?${params}`;
}
