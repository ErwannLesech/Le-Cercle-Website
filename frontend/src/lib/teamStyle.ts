import type { CSSProperties } from "react";

/*
  Identité visuelle par défaut d'une équipe : tant qu'aucun logo ni bandeau n'est
  téléversé, l'équipe est représentée par la lettre grecque de son nom, posée sur
  sa couleur. L'encre du symbole est calculée (claire sur fond sombre, sombre sur
  fond clair) pour rester lisible quel que soit le thème du site.
*/

const GREEK_LETTERS: Record<string, string> = {
  alpha: "Α",
  beta: "Β",
  gamma: "Γ",
  delta: "Δ",
  epsilon: "Ε",
  zeta: "Ζ",
  eta: "Η",
  theta: "Θ",
  iota: "Ι",
  kappa: "Κ",
  lambda: "Λ",
  mu: "Μ",
  nu: "Ν",
  xi: "Ξ",
  omicron: "Ο",
  pi: "Π",
  rho: "Ρ",
  sigma: "Σ",
  tau: "Τ",
  upsilon: "Υ",
  phi: "Φ",
  chi: "Χ",
  psi: "Ψ",
  omega: "Ω",
};

/** La lettre grecque (majuscule) correspondant au nom d'une équipe, ou null. */
export function greekLetterOf(name: string): string | null {
  const key = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^(team|equipe)\s+/, "")
    .trim();
  if (GREEK_LETTERS[key]) return GREEK_LETTERS[key];
  // « Alpha Blue », « Delta 2 » : le premier mot suffit.
  return GREEK_LETTERS[key.split(/\s+/)[0]] ?? null;
}

const HEX = /^#([0-9a-f]{6})$/i;

/**
 * Accent d'une ligne de match : la couleur de chaque équipe du Cercle part de son bord et s'efface vers le fond
 * du thème (classe `.match-tint`, styles/app.css). Une équipe externe prend la couleur de son logo (calculée par le serveur) ; sans couleur ni logo, pas d'accent ; sans aucune
 * couleur, la ligne reste neutre.
 */
export function matchTintStyle(a: string | null | undefined, b: string | null | undefined): CSSProperties | undefined {
  const valid = (color: string | null | undefined) => (color && HEX.test(color.trim()) ? color.trim() : null);
  const [left, right] = [valid(a), valid(b)];
  if (!left && !right) return undefined;
  return { "--tint-a": left ?? "transparent", "--tint-b": right ?? "transparent" } as CSSProperties;
}

/** Luminance relative WCAG d'une couleur #rrggbb, ou null si le format est invalide. */
function luminance(hex: string): number | null {
  const match = HEX.exec(hex.trim());
  if (!match) return null;
  const n = parseInt(match[1], 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** Encre lisible sur cette couleur de fond : blanc cassé si elle est sombre, noir d'encre sinon. */
export function inkOn(color: string | null | undefined): string {
  const l = color ? luminance(color) : null;
  if (l === null) return "var(--foreground)";
  // Seuil où le contraste avec le blanc et avec le noir s'équilibrent (~0.179).
  return l > 0.179 ? "#14110f" : "#faf7f2";
}

/** Variables CSS à poser sur un élément pour lui donner la couleur de l'équipe et son encre. */
export function teamColorVars(color: string | null | undefined): CSSProperties | undefined {
  if (!color || luminance(color) === null) return undefined;
  return { "--team-color": color, "--team-ink": inkOn(color) } as CSSProperties;
}
