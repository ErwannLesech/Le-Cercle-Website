import type { Locale } from "@/i18n/translations";
import { api } from "./http";
import { championLabel, type RiotAccount } from "./riot";

/*
  Équipes, joueurs et chronologies (API `/api/teams`, `/api/players`).

  Trois notions distinctes, à ne pas fusionner (cf. CLAUDE.md, contrainte n°7) :
  une ÉQUIPE, un JOUEUR (une personne) et un COMPTE RIOT (un compte de jeu).
  Un joueur porte ses comptes Riot, donc son rang : la page Équipes n'a qu'un
  appel à faire et n'affiche jamais deux fois la même personne.
*/

/**
 * Postes et fonctions d'une fiche. Point isolé : à garder aligné sur
 * PLAYER_POSITIONS côté backend (app/models/player.py) ; les libellés publics sont
 * dans i18n/translations.ts (`teams.positions`), ceux de l'administration ci-dessous.
 */
export const POSITIONS = [
  "top",
  "jungle",
  "mid",
  "adc",
  "support",
  "fill",
  "coach",
  "manager",
  "analyst",
  "stylist",
  "community_manager",
  "other",
] as const;
export type Position = (typeof POSITIONS)[number];

export const POSITION_LABEL: Record<Position, string> = {
  top: "Top",
  jungle: "Jungle",
  mid: "Mid",
  adc: "ADC",
  support: "Support",
  fill: "Fill",
  coach: "Coach",
  manager: "Manager",
  analyst: "Analyste",
  stylist: "Styliste",
  community_manager: "Community manager",
  other: "Autre",
};

/**
 * Les cinq postes de la Faille, dans l'ordre de la carte : le mid au centre, la
 * botlane à sa droite, la jungle et le top à sa gauche. C'est cet ordre qui donne
 * la ligne de composition de la fiche d'équipe.
 */
export const LINEUP_ORDER = ["top", "jungle", "mid", "adc", "support"] as const;
export type LinePosition = (typeof LINEUP_ORDER)[number];

/** Postes qui relèvent du staff : jamais dans la ligne de composition. */
export const STAFF_POSITIONS: Position[] = ["coach", "manager", "analyst", "stylist", "community_manager", "other"];

/** Fonctions de staff posées par l'administration : la personne ne les change pas depuis la page Compte. */
export const ADMIN_SET_POSITIONS: Position[] = ["coach", "manager", "analyst", "stylist", "community_manager"];

/** Réseaux d'une fiche joueur, dans l'ordre d'affichage (aligné sur le backend). */
export const PLAYER_SOCIAL_NETWORKS = [
  "twitch",
  "youtube",
  "x",
  "instagram",
  "tiktok",
  "discord",
  "website",
] as const;
export type PlayerSocialNetwork = (typeof PLAYER_SOCIAL_NETWORKS)[number];

export const PLAYER_SOCIAL_LABEL: Record<PlayerSocialNetwork, string> = {
  twitch: "Twitch",
  youtube: "YouTube",
  x: "X",
  instagram: "Instagram",
  tiktok: "TikTok",
  discord: "Discord",
  website: "Site web",
};

/**
 * Nature d'un jalon de chronologie. Point isolé : aligné sur MILESTONE_KINDS côté
 * backend ; les libellés publics sont dans i18n/translations.ts (`teams.milestoneKinds`).
 */
export const MILESTONE_KINDS = ["founding", "roster", "result", "announcement", "other"] as const;
export type MilestoneKind = (typeof MILESTONE_KINDS)[number];

export const MILESTONE_KIND_LABEL: Record<MilestoneKind, string> = {
  founding: "Création",
  roster: "Roster",
  result: "Résultat",
  announcement: "Annonce",
  other: "Autre",
};

/** Champion fétiche : le libellé saisi, et sa vignette quand le nom est reconnu. */
export type SignatureChampion = { label: string; icon_url: string | null };

/** Une équipe d'une personne (lien vers sa fiche d'équipe). */
export type PlayerTeam = { id: string; slug: string; name: string };

/** Joueur tel qu'affiché sur le site. Les noms suivent l'API (snake_case). */
export type Player = {
  id: string;
  handle: string;
  position: string;
  is_substitute: boolean;
  avatar_url: string | null;
  country: string | null;
  description: string | null;
  description_en: string | null;
  /** Récit, entièrement facultatif : l'affichage s'adapte à ce qui est rempli. */
  quote: string | null;
  quote_en: string | null;
  signature_champions: SignatureChampion[];
  highlight: string | null;
  highlight_en: string | null;
  arrival: string | null;
  arrival_en: string | null;
  socials: Partial<Record<PlayerSocialNetwork, string>>;
  joined_on: string | null;
  /** Toutes ses équipes, la principale en premier (vide = sans équipe). */
  teams: PlayerTeam[];
  /** Leurs noms bout à bout (« Alpha, Bravo »), pour un sous-titre. */
  team_name: string | null;
  /** Certifié par le Cercle : cochée à la main en administration, jamais par le joueur. */
  is_approved: boolean;
  /** Comptes Riot visibles, compte principal en tête (vide pour le staff). */
  accounts: RiotAccount[];
};

/** La fiche vue par son propriétaire (page Compte) : l'état de verrouillage n'est jamais public. */
export type MyPlayer = Player & {
  /** Verrouillée par la modération : tout est en lecture seule (décision du 2026-10-09). */
  is_locked: boolean;
};

export type PlayerAdmin = Player & {
  /** Photo saisie à la main ; `avatar_url` est la photo effective (repli sur l'avatar Discord). */
  custom_avatar_url: string | null;
  discord_id: string | null;
  sort_order: number;
  is_visible: boolean;
  /**
   * Staff global sans équipe (head coach, manager général, recruteur…) : seuls ces
   * joueurs sans équipe apparaissent dans la section « sans équipe » de la page
   * publique Équipes. Un joueur communauté (créé par le bot Discord du classement,
   * cf. CLAUDE.md) reste à false : géré ici, jamais public tant que non coché.
   */
  is_global_staff: boolean;
  /**
   * Fiche verrouillée par la modération (abus) : à l'enregistrement, le serveur efface le récit,
   * y écrit « Le Cercle modération », retire la certification et met la personne en lecture seule.
   */
  is_locked: boolean;
  created_at: string;
};

export type Milestone = {
  id: string;
  kind: string;
  happened_on: string;
  title: string;
  title_en: string | null;
  detail: string | null;
  detail_en: string | null;
  competition: string | null;
  place: number | null;
  place_to: number | null;
  url: string | null;
};

export type MilestoneAdmin = Milestone & { sort_order: number; is_visible: boolean };

export type Team = {
  id: string;
  slug: string;
  name: string;
  game: string;
  division: string | null;
  tagline: string | null;
  tagline_en: string | null;
  logo_url: string | null;
  banner_url: string | null;
  description: string | null;
  description_en: string | null;
  /** Liseré de l'équipe au classement et sur le podium ; null = pas encore choisie. */
  color: string | null;
  founded_on: string | null;
  players: Player[];
  milestones: Milestone[];
};

export type TeamAdmin = Omit<Team, "players" | "milestones"> & {
  sort_order: number;
  is_visible: boolean;
  player_count: number;
  created_at: string;
  milestones: MilestoneAdmin[];
};

/** Jalon envoyé à l'enregistrement (la chronologie part avec l'équipe, en bloc). */
export type MilestoneInput = Omit<MilestoneAdmin, "id">;
export type TeamInput = Omit<TeamAdmin, "id" | "slug" | "player_count" | "created_at" | "milestones"> & {
  /** Vide = adresse déduite du nom à la création, et conservée aux modifications suivantes. */
  slug: string | null;
  milestones: MilestoneInput[];
};
export type PlayerInput = Omit<PlayerAdmin, "id" | "accounts" | "created_at" | "teams" | "team_name" | "signature_champions" | "custom_avatar_url"> & {
  /** Équipes de la personne, la principale en premier (vide = sans équipe). */
  team_ids: string[];
  /** À la saisie, ce ne sont que des libellés : le backend y ajoute les vignettes. */
  signature_champions: string[];
};

// --- Lecture selon la langue ---

/** Devise et présentation à afficher : repli sur le FR si la version anglaise est vide. */
export const localizedTeam = (team: Pick<Team, "tagline" | "tagline_en" | "description" | "description_en">, locale: Locale) => ({
  tagline: (locale === "en" && team.tagline_en) || team.tagline,
  description: (locale === "en" && team.description_en) || team.description,
});

/** Présentation et récit d'un joueur, même règle de repli. */
export const localizedPlayer = (player: Player, locale: Locale) => ({
  description: (locale === "en" && player.description_en) || player.description,
  quote: (locale === "en" && player.quote_en) || player.quote,
  highlight: (locale === "en" && player.highlight_en) || player.highlight,
  arrival: (locale === "en" && player.arrival_en) || player.arrival,
});

export const localizedMilestone = (milestone: Milestone, locale: Locale) => ({
  title: (locale === "en" && milestone.title_en) || milestone.title,
  detail: (locale === "en" && milestone.detail_en) || milestone.detail,
});

// --- Effectif ---

/** Réseaux renseignés, dans l'ordre d'affichage (jamais celui de la saisie). */
export const playerSocials = (player: Pick<Player, "socials">) =>
  PLAYER_SOCIAL_NETWORKS.flatMap((network) => {
    const url = player.socials[network];
    return url ? [{ network, url }] : [];
  });

/** Compte Riot principal (le premier renvoyé par l'API), ou null pour le staff. */
export const mainAccount = (player: Player): RiotAccount | null => player.accounts[0] ?? null;

/**
 * Champions signature d'un joueur.
 *
 * Par défaut, ce sont ses champions les plus maîtrisés (points de maîtrise) sur le
 * compte principal, synchronisés depuis Riot : rien à saisir.
 * Une liste renseignée dans l'administration prime : elle sert de surcharge quand
 * le joueur veut montrer autre chose que sa SoloQ du moment.
 */
export function signatureChampions(player: Player, limit = 3): SignatureChampion[] {
  if (player.signature_champions.length > 0) return player.signature_champions.slice(0, limit);
  const account = mainAccount(player);
  // Maîtrise d'abord ; les champions récents ne servent que tant que la maîtrise n'est pas encore synchronisée.
  const source = account?.top_champions?.length ? account.top_champions : (account?.recent_champions ?? []);
  return source.slice(0, limit).map((champion) => ({
    label: championLabel(champion.name, String(champion.id)),
    icon_url: champion.icon_url,
  }));
}

export type Lineup = {
  /** Les cinq postes de la Faille, dans l'ordre de la carte ; un poste peut être vide. */
  slots: { position: LinePosition; players: Player[] }[];
  /** Titulaires hors de ces cinq postes (« fill »…) : affichés à part, jamais perdus. */
  extras: Player[];
  substitutes: Player[];
  staff: Player[];
};

/**
 * Range un effectif en ligne de composition, remplaçants et staff.
 *
 * Aucun joueur n'est perdu en route : un poste en double remplit le même
 * emplacement, un poste inattendu tombe dans `extras`, et le staff est reconnu à
 * son poste (coach, manager, analyste…) qu'il soit remplaçant ou non.
 */
export function lineup(players: Player[]): Lineup {
  const staff = players.filter((player) => STAFF_POSITIONS.includes(player.position as Position));
  const rest = players.filter((player) => !staff.includes(player));
  const starters = rest.filter((player) => !player.is_substitute);
  const onLine = (position: LinePosition) => starters.filter((player) => player.position === position);
  return {
    slots: LINEUP_ORDER.map((position) => ({ position, players: onLine(position) })),
    extras: starters.filter((player) => !LINEUP_ORDER.includes(player.position as LinePosition)),
    substitutes: rest.filter((player) => player.is_substitute),
    staff,
  };
}

// --- Chronologie ---

/** Jalons qui portent un classement : ils composent le palmarès, sans saisie en double. */
export const honours = (milestones: Milestone[]) =>
  milestones.filter((milestone) => milestone.kind === "result" && milestone.place !== null);

/** Jalon le plus récent (l'API trie déjà du plus récent au plus ancien). */
export const latestMilestone = (milestones: Milestone[]): Milestone | null => milestones[0] ?? null;

/** « 1er », « 5e à 8e » : place d'un jalon, dans la langue active. */
export function placeLabel(milestone: Pick<Milestone, "place" | "place_to">, locale: Locale): string | null {
  if (milestone.place === null) return null;
  const ordinal = (place: number) => (locale === "fr" ? `${place}${place === 1 ? "er" : "e"}` : englishOrdinal(place));
  return milestone.place_to ? `${ordinal(milestone.place)} – ${ordinal(milestone.place_to)}` : ordinal(milestone.place);
}

function englishOrdinal(place: number): string {
  const rest = place % 100;
  if (rest >= 11 && rest <= 13) return `${place}th`;
  return `${place}${["th", "st", "nd", "rd"][place % 10] ?? "th"}`;
}

// --- Lecture publique ---
export const listTeams = () => api<Team[]>("/api/teams");

/** Fiches visibles des Discord demandés (organigramme de l'accueil) : seulement celles qui existent. */
export const listPlayersByDiscord = (discordIds: string[]) =>
  api<{ discord_id: string; player: Player }[]>(`/api/players/by-discord?ids=${discordIds.join(",")}`);
export const getTeam = (slug: string) => api<Team>(`/api/teams/${slug}`);
export const listPlayers = (withoutTeam = false) =>
  api<Player[]>(`/api/players${withoutTeam ? "?without_team=true" : ""}`);
/** La fiche du compte connecté (retrouvée par son Discord), pour l'onglet Compte. */
export const fetchMyPlayer = () => api<MyPlayer | null>("/api/players/me");

/**
 * Lier / délier un compte Riot depuis la page Compte - ce que fait `/lier` et
 * `/delier` sur le Discord du classement (docs/discord-classement.md), en
 * conservant la fiche joueur à jour en retour.
 */
export const linkMyAccount = (riotId: string) =>
  api<MyPlayer>("/api/players/me/riot-accounts", { method: "POST", json: { riot_id: riotId } });
/** Ce qu'un joueur modifie lui-même : le panneau « Récit » de l'administration. */
export type PlayerStoryInput = Pick<
  PlayerInput,
  "description" | "description_en" | "quote" | "quote_en" | "signature_champions" | "highlight" | "highlight_en" | "arrival" | "arrival_en" | "socials"
>;
export const updateMyStory = (input: PlayerStoryInput) =>
  api<MyPlayer>("/api/players/me/story", { method: "PUT", json: input });
/** Pseudo, pays et date d'arrivée : ce que le joueur règle lui-même depuis sa page Compte. */
export type PlayerProfileInput = { handle: string; country: string | null; joined_on: string | null };
export const updateMyProfile = (input: PlayerProfileInput) =>
  api<MyPlayer>("/api/players/me/profile", { method: "PUT", json: input });
/** Rôles de jeu qu'un joueur peut se donner lui-même (le staff reste posé par l'administration). */
export const SELF_POSITIONS = ["top", "jungle", "mid", "adc", "support", "fill"] as const;
export const updateMyPosition = (position: (typeof SELF_POSITIONS)[number]) =>
  api<MyPlayer>("/api/players/me/position", { method: "PUT", json: { position } });
export const unlinkMyAccount = (accountId: string) =>
  api<void>(`/api/players/me/riot-accounts/${accountId}`, { method: "DELETE" });

// --- Administration ---
export const adminListTeams = () => api<TeamAdmin[]>("/api/admin/teams");
export const adminGetTeam = (id: string) => api<TeamAdmin>(`/api/admin/teams/${id}`);
export const adminCreateTeam = (input: TeamInput) => api<TeamAdmin>("/api/admin/teams", { method: "POST", json: input });
export const adminUpdateTeam = (id: string, input: TeamInput) =>
  api<TeamAdmin>(`/api/admin/teams/${id}`, { method: "PUT", json: input });
export const adminDeleteTeam = (id: string) => api<void>(`/api/admin/teams/${id}`, { method: "DELETE" });

export const adminListPlayers = () => api<PlayerAdmin[]>("/api/admin/players");
export const adminGetPlayer = (id: string) => api<PlayerAdmin>(`/api/admin/players/${id}`);
export const adminCreatePlayer = (input: PlayerInput) =>
  api<PlayerAdmin>("/api/admin/players", { method: "POST", json: input });
export const adminUpdatePlayer = (id: string, input: PlayerInput) =>
  api<PlayerAdmin>(`/api/admin/players/${id}`, { method: "PUT", json: input });
export const adminDeletePlayer = (id: string) => api<void>(`/api/admin/players/${id}`, { method: "DELETE" });
