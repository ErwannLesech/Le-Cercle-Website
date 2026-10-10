/*
  Comptes officiels de la structure - point ISOLÉ : c'est ICI (et nulle part ailleurs) qu'on renseigne les
  adresses des réseaux du Cercle. Elles sont lues par le pied de page, le bouton Discord de l'en-tête, la
  page Recrutement et le JSON-LD de `index.html` (`sameAs`, injecté à la construction par `vite.config.ts`,
  d'où l'absence d'import avec alias `@/` dans ce fichier).

  Décision développeur du 2026-10-09, à valider avec le client : adresses fournies par Aton. Le Twitch et
  le YouTube du Cercle n'existent pas encore : en attendant, on affiche ceux d'Aton, marqués
  `provisional: true`. Ils restent hors du `sameAs` (qui ne doit lister que des comptes de l'organisation).
  Quand les comptes du Cercle existent, remplacer `url` / `handle` et retirer `provisional`.
*/
export type SocialKey = "discord" | "x" | "instagram" | "tiktok" | "twitch" | "youtube";

export type SocialLink = {
  key: SocialKey;
  /** Nom du réseau, identique en français et en anglais. */
  label: string;
  /** Identifiant affiché, tel qu'il apparaît sur le réseau (absent pour Discord : une invitation n'a pas de pseudo). */
  handle?: string;
  url: string;
  /** Compte d'Aton prêté en attendant celui du Cercle : exclu des données structurées. */
  provisional?: boolean;
};

export const DISCORD_URL = "https://discord.gg/rp6BrEfxgc";

/** Adresse de contact publique (également lue par `legal/entity.ts`). */
export const CONTACT_EMAIL = "contact.lecercle1@gmail.com";

export const SOCIAL_LINKS: readonly SocialLink[] = [
  { key: "discord", label: "Discord", url: DISCORD_URL },
  { key: "x", label: "X", handle: "@lecercle_0ff", url: "https://x.com/lecercle_0ff" },
  { key: "instagram", label: "Instagram", handle: "@lecercle.0ff", url: "https://www.instagram.com/lecercle.0ff" },
  { key: "tiktok", label: "TikTok", handle: "@lecercle.off", url: "https://www.tiktok.com/@lecercle.off" },
  { key: "twitch", label: "Twitch", handle: "@at0n_1", url: "https://www.twitch.tv/at0n_1", provisional: true },
  {
    key: "youtube",
    label: "YouTube",
    handle: "@ATON__1-d3s",
    url: "https://www.youtube.com/@ATON__1-d3s",
    provisional: true,
  },
];

/** Adresses à déclarer à Google comme comptes officiels de l'organisation (`sameAs`). */
export const SAME_AS_URLS: string[] = SOCIAL_LINKS.filter((link) => !link.provisional).map((link) => link.url);
