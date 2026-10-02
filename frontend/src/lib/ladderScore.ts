import { TIERS, type RiotAccount } from "@/data/riot";

/*
  Score absolu d'un compte, pour dimensionner les barres du classement (kit : « largeur des barres = LP du joueur /
  LP du n°1 »). Les LP de l'API sont ceux du PALIER (0-100, puis illimités à partir de Maître) : prendre les LP bruts
  mettrait un Diamant I 99 LP au niveau d'un Platine IV 99 LP. On compte donc le palier et la division en plus :
  chaque division vaut 100 points, chaque palier 400. Le LP AFFICHÉ reste celui de l'API.
*/

const DIVISION_ORDER = ["IV", "III", "II", "I"];

export function ladderScore(account: Pick<RiotAccount, "tier" | "division" | "league_points">): number {
  const tier = Math.max(0, TIERS.indexOf(account.tier?.toUpperCase() as (typeof TIERS)[number]));
  if (tier === 0) return 0;
  const division = Math.max(0, DIVISION_ORDER.indexOf(account.division ?? ""));
  return tier * 400 + division * 100 + account.league_points;
}

/** Largeur d'une barre en pourcentage, relative au n°1 (jamais invisible : au moins 3 %). */
export const barWidth = (score: number, top: number): string =>
  `${Math.max(3, Math.min(100, (score / (top || 1)) * 100)).toFixed(1)}%`;
