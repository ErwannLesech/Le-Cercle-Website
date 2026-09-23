import { api } from "./http";

/*
  Comptes Riot tels que les renvoie l'API (`/api/ladder`, fiches d'équipe,
  administration). Tout vient de la base : le site n'appelle jamais Riot
  lui-même (cf. CLAUDE.md, contrainte n°1). Les adresses d'images (icône de
  profil, vignettes de champions, emblème de rang) sont fabriquées par le
  backend depuis Data Dragon.
*/

/** Paliers du plus bas au plus haut : sert au tri et au libellé du rang. */
export const TIERS = [
  "UNRANKED",
  "IRON",
  "BRONZE",
  "SILVER",
  "GOLD",
  "PLATINUM",
  "EMERALD",
  "DIAMOND",
  "MASTER",
  "GRANDMASTER",
  "CHALLENGER",
] as const;
export type Tier = (typeof TIERS)[number];

/** Paliers sans division (la division n'est pas affichée au-dessus de Diamant). */
const APEX_TIERS = new Set<string>(["MASTER", "GRANDMASTER", "CHALLENGER"]);

export type ChampionPlayed = { id: number; name: string | null; games: number; icon_url: string | null };

/** Files classées suivies, dans l'ordre d'affichage : la SoloQ d'abord. */
export const RANKED_QUEUES = ["soloq", "flex"] as const;
export type RankedQueue = (typeof RANKED_QUEUES)[number];

/** Rang d'un compte sur une file. Servi avec les fiches joueurs, pas avec le classement. */
export type RankedEntry = {
  queue: string;
  queue_key: string;
  tier: string;
  division: string | null;
  league_points: number;
  wins: number;
  losses: number;
  games: number;
  win_rate: number | null;
  emblem_url: string | null;
  is_hot_streak: boolean;
  is_inactive: boolean;
  updated_at: string | null;
};

export type LiveGame = {
  game_id: string;
  queue_id: number | null;
  queue_key: string | null;
  champion_id: number | null;
  champion_name: string | null;
  champion_icon_url: string | null;
  started_at: string | null;
  checked_at: string | null;
};

/** Joueur de la structure à qui appartient le compte (null = compte de la communauté). */
export type AccountPlayer = {
  id: string;
  handle: string;
  position: string;
  avatar_url: string | null;
  team_id: string | null;
  team_name: string | null;
};

/** Compte Riot affiché sur le site (classement, fiche joueur). */
export type RiotAccount = {
  id: string;
  riot_id: string;
  game_name: string;
  tag_line: string;
  display_name: string;
  platform: string;
  profile_icon_url: string | null;
  summoner_level: number | null;
  tier: string;
  division: string | null;
  league_points: number;
  wins: number;
  losses: number;
  games: number;
  win_rate: number | null;
  streak: number;
  emblem_url: string | null;
  recent_champions: ChampionPlayed[];
  is_in_game: boolean;
  live: LiveGame | null;
  player: AccountPlayer | null;
  refreshed_at: string | null;
  /** Rangs par file (SoloQ, Flex) — vide au classement, qui n'affiche que la SoloQ. */
  ranks: RankedEntry[];
};

export type RiotAccountAdmin = RiotAccount & {
  puuid: string;
  discord_id: string | null;
  player_id: string | null;
  is_main: boolean;
  is_visible: boolean;
  is_verified: boolean;
  source: string;
  refresh_error: string | null;
  created_at: string;
};

/** Ajout d'un compte : le Riot ID est vérifié auprès de Riot par le backend. */
export type RiotAccountInput = {
  riot_id: string;
  player_id: string | null;
  is_main: boolean;
  display_name?: string | null;
  is_visible?: boolean;
};

/** « Diamant II · 42 LP », ou le palier seul au-dessus de Diamant. Null si non classé. */
export function rankLabel(account: Pick<RiotAccount, "tier" | "division">, tierNames: Record<string, string>): string | null {
  const tier = account.tier?.toUpperCase();
  if (!tier || tier === "UNRANKED") return null;
  const name = tierNames[tier] ?? tier;
  return APEX_TIERS.has(tier) || !account.division ? name : `${name} ${account.division}`;
}

/** « Diamant I », pour un rang de file (même règle que rankLabel). */
export const queueRankLabel = (entry: RankedEntry, tierNames: Record<string, string>) =>
  rankLabel(entry, tierNames);

/** Rang d'un compte sur une file donnée, ou null s'il n'y est pas classé. */
export const rankFor = (account: Pick<RiotAccount, "ranks">, queue: RankedQueue): RankedEntry | null =>
  account.ranks.find((rank) => rank.queue_key === queue && rank.tier.toUpperCase() !== "UNRANKED") ?? null;

/**
 * Nom lisible d'un champion depuis son nom technique Data Dragon : « LeeSin » →
 * « Lee Sin ». On ne coupe qu'entre une minuscule et une majuscule, ce qui laisse
 * « KSante » et « Kaisa » intacts plutôt que de les massacrer.
 */
export const championLabel = (name: string | null, fallback = "?") =>
  name ? name.replace(/([a-z])([A-Z])/g, "$1 $2") : fallback;

/**
 * Winrate arrondi à l'entier, ou null sans partie classée enregistrée. L'API envoie
 * déjà un pourcentage (55.0 = 55 %), il n'y a donc rien à multiplier.
 */
export const winRatePercent = (entry: { win_rate: number | null }) =>
  entry.win_rate === null ? null : Math.round(entry.win_rate);

// --- Administration ---
export const adminListAccounts = () => api<RiotAccountAdmin[]>("/api/admin/riot/accounts");
export const adminCreateAccount = (input: RiotAccountInput) =>
  api<RiotAccountAdmin>("/api/admin/riot/accounts", { method: "POST", json: input });
export const adminUpdateAccount = (
  id: string,
  input: { display_name?: string | null; player_id: string | null; is_main: boolean; is_visible: boolean },
) => api<RiotAccountAdmin>(`/api/admin/riot/accounts/${id}`, { method: "PUT", json: input });
export const adminDeleteAccount = (id: string) => api<void>(`/api/admin/riot/accounts/${id}`, { method: "DELETE" });
