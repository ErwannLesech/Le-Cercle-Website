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

export type ChampionMastery = { id: number; name: string | null; points: number; icon_url: string | null };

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
  position_icon_url: string | null;
  avatar_url: string | null;
  /** Certifié par le Cercle (coche à côté du pseudo). */
  is_approved: boolean;
  /** Équipe principale : le badge n'en montre qu'une. */
  team_id: string | null;
  team_slug: string | null;
  team_name: string | null;
  /** Liseré de l'équipe (hex) ; null = pas encore choisie. */
  team_color: string | null;
  /** Toutes ses équipes (le filtre par équipe les connaît toutes). */
  teams: { id: string; slug: string; name: string; color: string | null }[];
};

/** Une partie de l'historique (mini-frise du classement, fiche joueur). */
export type Match = {
  match_id: string;
  queue_id: number;
  queue_key: string | null;
  started_at: string;
  duration_seconds: number;
  is_remake: boolean;
  champion_id: number;
  champion_name: string | null;
  champion_icon_url: string | null;
  team_position: string | null;
  kills: number;
  deaths: number;
  assists: number;
  kda: number | null;
  cs: number;
  gold_earned: number;
  damage_to_champions: number;
  vision_score: number;
  win: boolean;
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
  /** 3 champions les plus maîtrisés (points de maîtrise décroissants). */
  top_champions: ChampionMastery[];
  is_in_game: boolean;
  live: LiveGame | null;
  player: AccountPlayer | null;
  refreshed_at: string | null;
  /** Rangs par file (SoloQ, Flex) - vide au classement, qui n'affiche que la SoloQ. */
  ranks: RankedEntry[];
  /** 5 dernières games SoloQ (mini-frise du classement) ; vide sur les fiches joueurs. */
  recent_matches: Match[];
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

/** Une ligne du podium d'équipes (`GET /api/ladder/teams`). */
export type TeamStanding = {
  team_id: string;
  slug: string;
  name: string;
  logo_url: string | null;
  color: string | null;
  total_league_points: number;
  ranked_player_count: number;
};

/** Un champion banni (les deux équipes), dans une partie en cours. */
export type LiveBan = {
  team_id: number | null;
  champion_id: number | null;
  champion_name: string | null;
  champion_icon_url: string | null;
};

/**
 * Un des 10 participants d'une partie en cours. RGPD : `is_ours` seul distingue nos
 * comptes - aucune identité n'est envoyée pour les autres participants.
 */
export type LiveParticipant = {
  team_id: number | null;
  champion_id: number | null;
  champion_name: string | null;
  champion_icon_url: string | null;
  spell1_id: number | null;
  spell2_id: number | null;
  keystone_id: number | null;
  is_ours: boolean;
  /** Pseudo et poste habituel : renseignés seulement pour un des nôtres (`is_ours`). */
  display_name: string | null;
  position: string | null;
};

/** Tuile de l'onglet « En ce moment » (`GET /api/ladder/live`) : un de nos comptes en jeu. */
export type LiveGameTile = {
  account_id: string;
  riot_id: string;
  display_name: string;
  profile_icon_url: string | null;
  tier: string;
  division: string | null;
  league_points: number;
  player: AccountPlayer | null;
  game_id: string;
  queue_id: number | null;
  queue_key: string | null;
  started_at: string | null;
  checked_at: string | null;
  bans: LiveBan[];
  participants: LiveParticipant[];
};

// --- Lecture publique (classement) ---
export const listLadder = () => api<RiotAccount[]>("/api/ladder");
export const listTeamStandings = () => api<TeamStanding[]>("/api/ladder/teams");
export const listLiveGames = () => api<LiveGameTile[]>("/api/ladder/live");
/** État de la file de synchronisation (avancement du job en cours, dernier terminé…). */
export const ladderSyncStatus = () => api<SyncStatus>("/api/ladder/sync");
/** Bouton « Actualiser le classement » : dépose une synchronisation complète, ne l'attend pas. */
export const refreshLadder = () => api<{ id: string }>("/api/ladder/refresh-all", { method: "POST" });

export type SyncJob = {
  id: string;
  scope: string;
  label: string;
  state: "queued" | "running" | "done" | "failed";
  total: number;
  done: number;
  errors: number;
  skipped: number;
  queued_at: string;
  started_at: string | null;
  finished_at: string | null;
  message: string | null;
};

export type SyncStatus = {
  configured: boolean;
  periodic_enabled: boolean;
  interval_seconds: number;
  queued: number;
  running: SyncJob | null;
  jobs: SyncJob[];
};

// --- Administration ---
export const adminListAccounts = () => api<RiotAccountAdmin[]>("/api/admin/riot/accounts");
export const adminCreateAccount = (input: RiotAccountInput) =>
  api<RiotAccountAdmin>("/api/admin/riot/accounts", { method: "POST", json: input });
export const adminUpdateAccount = (
  id: string,
  input: { display_name?: string | null; player_id: string | null; is_main: boolean; is_visible: boolean },
) => api<RiotAccountAdmin>(`/api/admin/riot/accounts/${id}`, { method: "PUT", json: input });
export const adminDeleteAccount = (id: string) => api<void>(`/api/admin/riot/accounts/${id}`, { method: "DELETE" });
