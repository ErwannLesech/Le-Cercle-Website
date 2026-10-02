/**
 * `srcset` d'une image importée depuis l'administration. Le backend (`app/services/media.py`) enregistre, pour chaque
 * import, `<id>.webp` (jusqu'à 2400 px) et trois déclinaisons `<id>-480.webp`, `-960`, `-1600` : le navigateur choisit
 * la plus petite qui suffit au cadre et à l'écran (un mobile ne télécharge pas l'image de 2400 px). Les largeurs sont à
 * garder identiques à `VARIANT_WIDTHS` côté backend.
 *
 * Ne s'applique qu'aux imports récents : un lien externe ou un ancien fichier (.png, .jpg…) n'a pas de déclinaisons,
 * la fonction renvoie alors `undefined` et l'image garde son seul `src`.
 */
const VARIANT_WIDTHS = [480, 960, 1600] as const;
const UPLOADED_WEBP = /^(\/media\/[0-9a-f]{32})\.webp$/;

export function mediaSrcSet(url: string | null | undefined): string | undefined {
  const match = url ? UPLOADED_WEBP.exec(url) : null;
  if (!match) return undefined;
  return VARIANT_WIDTHS.map((width) => `${match[1]}-${width}.webp ${width}w`).join(", ");
}

/** Tailles par défaut (`sizes`) selon l'emplacement : la part de la largeur d'écran que prend l'image. */
export const MEDIA_SIZES = {
  /** Colonne du panneau « À la une » : la moitié de la zone utile (80 % de l'écran) sur grand écran, tout sinon. */
  feature: "(min-width: 900px) 40vw, 100vw",
  /** Carte dans une grille de trois colonnes. */
  card: "(min-width: 900px) 27vw, (min-width: 560px) 45vw, 100vw",
  /** Image pleine largeur de la zone utile (en-tête d'article ou d'événement). */
  wide: "(min-width: 1100px) 80vw, 100vw",
} as const;
