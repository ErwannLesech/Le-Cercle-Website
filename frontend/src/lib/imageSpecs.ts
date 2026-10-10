/**
 * Formats d'image conseillés, un par emplacement où l'administration peut poser un visuel. Source unique : l'aide
 * affichée sous chaque champ image (`ImageField`) et le contrôle à l'import (`checkImage`) lisent ce fichier, de façon
 * à ce que la consigne donnée à l'équipe suive le CSS (décision développeur du 2026-10-02, à valider avec le client).
 *
 * Ces valeurs reflètent l'affichage réel du site, qui est fluide (marges de 10 % de chaque côté sur grand écran, cf.
 * `theme.css`) : le cadre garde le MÊME ratio quelle que soit la taille de l'écran, seule sa taille en pixels varie. On
 * conseille donc une image deux fois plus large que le cadre le plus grand (affichage net sur écran 4K / Retina).
 * Pour changer un ratio, modifier ici ET le CSS correspondant (indiqué dans `css`).
 */
export type ImageSpec = {
  /** Nom de l'emplacement, pour le guide de l'administration. */
  label: string;
  /** Largeur / hauteur du cadre d'affichage ; `null` = l'image s'affiche en entier, sans cadre. */
  ratio: number | null;
  /** « cover » : l'image remplit le cadre et ses bords sont rognés ; « contain » : elle est entière, avec des marges. */
  fit: "cover" | "contain";
  ratioLabel: string;
  /** Dimensions à exporter. */
  size: string;
  /** Largeur en dessous de laquelle l'image paraîtra floue sur grand écran. */
  minWidth: number;
  format: string;
  /** Où le visuel apparaît sur le site. */
  where: string;
  /** Conseil de cadrage ou de préparation. */
  tip?: string;
  /** Règle CSS qui fixe le cadre (pour retrouver où modifier). */
  css: string;
};

export const IMAGE_SPECS = {
  postCover: {
    label: "Couverture d’actualité",
    ratio: 16 / 9,
    fit: "cover",
    ratioLabel: "16:9 (paysage)",
    size: "1600 × 900 px",
    minWidth: 1200,
    format: "JPG ou WebP",
    where:
      "Diapositive « À la une » de l’accueil, vignette des actualités, en-tête de l’article. Sans image : une vignette d’encre.",
    tip: "Garder le sujet et le texte éventuel au centre : sur mobile et dans les listes, quelques pixels sur les bords peuvent être rognés.",
    css: "da.css .feat-media, .ncard .thumb ; NewsDetail aspect-[16/9]",
  },
  eventCover: {
    label: "Couverture d’événement",
    ratio: 16 / 9,
    fit: "cover",
    ratioLabel: "16:9 (paysage)",
    size: "1600 × 900 px",
    minWidth: 1200,
    format: "JPG ou WebP",
    where:
      "Diapositive « À la une » de l’accueil, vignettes des listes, en-tête de la page de l’événement. Sans image : une vignette d’encre.",
    tip: "Le cadre est en 16:9 partout (accueil, page Events, vignettes, en-tête de l’événement) : une image 16:9 s’affiche en entier. Garder le sujet et le texte éventuel au centre, des pixels sur les bords peuvent être rognés dans les petites vignettes.",
    css: "da.css .feat-media, .ncard .thumb ; EventBanner, EventRow (EventCards), EventDetail : aspect-[16/9]",
  },
  eventImage: {
    label: "Visuel de galerie d’événement",
    ratio: null,
    fit: "contain",
    ratioLabel: "libre (affichée en entier)",
    size: "1600 px sur le grand côté",
    minWidth: 800,
    format: "JPG ou WebP",
    where: "Galerie de la page de l’événement (affichée en entier, agrandie au clic).",
    css: "ResultsAndGallery.tsx",
  },
  teamLogo: {
    label: "Logo d’équipe",
    ratio: 1,
    fit: "contain",
    ratioLabel: "1:1 (carré)",
    size: "512 × 512 px",
    minWidth: 256,
    format: "PNG ou WebP à fond transparent (SVG par lien)",
    where:
      "Bannière d’équipe de l’accueil (sur la couleur de l’équipe), podium et classement, en-tête de la fiche équipe.",
    tip: "Laisser environ 10 % de marge autour du dessin, sans fond ni cadre : le logo est blanc, le site le pose sur une plaque noire (sauf sur la bannière, où il repose sur la couleur de l’équipe) et le réduit à 60 % de la largeur de la bannière.",
    css: "da.css .bn .cloth img, .pod .art .sym img ; app.css .team-header-logo",
  },
  teamBanner: {
    label: "Bandeau d’équipe",
    ratio: 4,
    fit: "cover",
    ratioLabel: "4:1 (bandeau très large)",
    size: "2400 × 600 px",
    minWidth: 1600,
    format: "JPG ou WebP",
    where:
      "Fond de l’en-tête de la fiche équipe, en filigrane (16 % d’opacité, en noir et blanc) derrière le titre. Sans bandeau : un aplat de la couleur de l’équipe.",
    tip: "Le cadre s’étire avec l’écran et sa hauteur dépend du texte : seul le centre de l’image est sûr d’être visible. Préférer un dessin ou une trame à une photo.",
    css: "app.css .team-banner",
  },
  partnerLogo: {
    label: "Logo de partenaire",
    ratio: 1,
    fit: "contain",
    ratioLabel: "1:1 (carré)",
    size: "512 × 512 px",
    minWidth: 256,
    format: "PNG ou WebP à fond transparent (SVG par lien)",
    where: "Bande de logos de l’accueil et page Partenaires (cadre carré sans fond, cartes principal / officiel / soutien).",
    tip: "Laisser environ 10 % de marge autour du logo, sans fond ni cadre : le site le centre dans un cadre carré, directement sur le fond de la page (pas de plaque blanche), un logo très tassé paraîtrait minuscule.",
    css: "da.css .plogos .pl ; PartnerCards.tsx",
  },
  creatorAvatar: {
    label: "Avatar de créateur",
    ratio: 1,
    fit: "cover",
    ratioLabel: "1:1 (carré)",
    size: "800 × 800 px",
    minWidth: 400,
    format: "JPG ou WebP",
    where: "Carte du créateur (recadrée en 4:3), pastille ronde dans l’encart « En direct ». Sans image : les initiales.",
    tip: "Visage ou sujet centré, avec de l’air autour : la carte rogne le haut et le bas, la pastille coupe les coins.",
    css: "da.css .ccard .ph ; CreatorCards.tsx",
  },
  playerAvatar: {
    label: "Avatar de joueur",
    ratio: 1,
    fit: "cover",
    ratioLabel: "1:1 (carré)",
    size: "512 × 512 px",
    minWidth: 256,
    format: "JPG ou WebP",
    where: "Fiche joueur, médaillon des équipes, podium du classement (toujours en rond).",
    tip: "Visage centré : les coins sont coupés par le rond.",
    css: "da.css .pod .art ; PlayerMedallion.tsx",
  },
} satisfies Record<string, ImageSpec>;

export type ImageSpecKey = keyof typeof IMAGE_SPECS;

/** Écart de ratio toléré avant d'avertir (un cadre « cover » rogne l'image : 15 % reste peu visible). */
const RATIO_TOLERANCE = 0.15;

/**
 * Avertissements (jamais bloquants) pour une image réellement chargée : trop petite pour un grand écran, ou ratio
 * éloigné du cadre (une image « cover » serait alors rognée). Liste vide = rien à signaler.
 */
export function checkImage(spec: ImageSpec, width: number, height: number): string[] {
  if (!width || !height) return []; // SVG sans dimensions intrinsèques, par exemple
  const warnings: string[] = [];
  if (width < spec.minWidth) {
    warnings.push(`Image petite (${width} px de large, ${spec.minWidth} px minimum conseillés) : elle risque d’être floue sur grand écran.`);
  }
  if (spec.fit === "cover" && spec.ratio) {
    const gap = Math.abs(width / height / spec.ratio - 1);
    if (gap > RATIO_TOLERANCE) {
      warnings.push(
        `Format ${width} × ${height} px alors que le cadre est en ${spec.ratioLabel} : l’image sera rognée (voir l’aperçu).`,
      );
    }
  }
  return warnings;
}
