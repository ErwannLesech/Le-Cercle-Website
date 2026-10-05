import { LEGAL_ENTITY } from "@/legal/entity";

/*
  Référencement : adresse publique et image de partage par défaut. L'adresse vient de
  `legal/entity.ts` (une seule source, aussi lue par `vite.config.ts` pour le HTML statique) ;
  `/og-cover.png` est le visuel 1200 × 630 de `public/`, utilisé quand une page n'a pas
  d'image à elle (aperçu Discord, X, Facebook, Google Discover).
*/
export const SITE_URL = LEGAL_ENTITY.siteUrl.replace(/\/$/, "");
export const SITE_NAME = LEGAL_ENTITY.siteName;
export const DEFAULT_SHARE_IMAGE = `${SITE_URL}/og-cover.png`;

/** Identifiant (@id) de l'organisation, défini dans `index.html` : les fiches s'y rattachent. */
export const ORGANIZATION_ID = `${SITE_URL}/#organization`;

/** Adresse absolue : les médias de l'administration sont servis en `/media/...`. */
export function absoluteUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${SITE_URL}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
}

/** Texte sur une ligne, borné : une meta description utile tient en ~160 caractères. */
export function clip(text: string | null | undefined, max = 160): string | undefined {
  const flat = text?.replace(/\s+/g, " ").trim();
  if (!flat) return undefined;
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}
