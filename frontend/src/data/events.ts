import type { Locale } from "@/i18n/translations";
import { api } from "./http";

/**
 * Types d'événement, dans l'ordre d'affichage des filtres. Point isolé : à garder aligné sur
 * EVENT_TYPES côté backend (app/models/event.py) ; les libellés publics sont dans
 * i18n/translations.ts (`events.types`), ceux de l'admin ci-dessous.
 */
export const EVENT_TYPES = ["tournament", "internal", "contest", "community"] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export const TYPE_LABEL: Record<EventType, string> = {
  tournament: "Tournoi",
  internal: "Compétition interne",
  contest: "Concours",
  community: "Animation communautaire",
};

/** Statut déduit des dates par le backend (jamais saisi). */
export type Phase = "upcoming" | "ongoing" | "past";
export type RegistrationStatus = "soon" | "open" | "closed";
export const REGISTRATION_STATUSES = ["soon", "open", "closed"] as const;
export const REGISTRATION_LABEL: Record<RegistrationStatus, string> = {
  soon: "Bientôt ouvertes",
  open: "Ouvertes",
  closed: "Closes",
};

/** Formats de phase (alignés sur STAGE_FORMATS côté backend). */
export const STAGE_FORMATS = ["single_elimination", "double_elimination", "round_robin", "league", "free"] as const;
export type StageFormat = (typeof STAGE_FORMATS)[number];
export const FORMAT_LABEL: Record<StageFormat, string> = {
  single_elimination: "Élimination directe",
  double_elimination: "Double élimination",
  round_robin: "Poules",
  league: "Championnat",
  free: "Format libre",
};

/** Un forfait désigne son vainqueur (trophée) ou a un score qui départage : le serveur refuse sinon. */
export const isUndecidedForfeit = (match: Match) =>
  match.status === "forfeit" &&
  match.winner === null &&
  !(match.a_score !== null && match.b_score !== null && match.a_score !== match.b_score);

/** Formats à classement (poules, championnat) : les autres sont des arbres. */
export const isTableFormat = (format: StageFormat) => format === "round_robin" || format === "league";
/** Formats qui ont un classement à afficher : poules, championnat et format libre (matchs saisis un par un). */
export const hasStandings = (format: StageFormat) => isTableFormat(format) || format === "free";
/** Poule unique d'un championnat (miroir de LEAGUE_GROUP, backend models/event.py). */
export const LEAGUE_GROUP = "A";

export type BracketSide = "winners" | "losers" | "final" | "group";
/** Format d'une rencontre (manches gagnantes au meilleur de) et statuts particuliers du planning. */
export const BEST_OF_VALUES = [1, 3, 5] as const;
export type BestOf = (typeof BEST_OF_VALUES)[number];
export const MATCH_STATUSES = ["postponed", "forfeit"] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];
/** Un match, repéré par ses coordonnées (cf. backend services/brackets.py). */
export type Match = {
  bracket: BracketSide;
  group_name: string | null;
  round_no: number;
  match_no: number;
  a_name: string | null;
  b_name: string | null;
  a_score: number | null;
  b_score: number | null;
  winner: "a" | "b" | null;
  is_bye: boolean;
  /** Planning : date et heure prévues (ISO avec fuseau), null = pas encore planifié. */
  starts_at: string | null;
  best_of: BestOf | null;
  status: MatchStatus | null;
  /** Points rapportés au classement par ce match (format libre) ; null = POINTS_PER_WIN au vainqueur, 0 au perdant. */
  win_points?: number | null;
  loss_points?: number | null;
};
/** Points d'une victoire par défaut au classement (miroir de POINTS_PER_WIN, backend services/brackets.py). */
export const POINTS_PER_WIN = 1;
/** Points qu'un match du format libre peut rapporter, en plus ou en moins (miroir de MAX_MATCH_POINTS, backend). */
export const MAX_MATCH_POINTS = 99;
/** Points du vainqueur et du perdant d'un match : miroir de `match_points` (backend services/brackets.py). */
export const matchPoints = (match: Match): [number, number] => [match.win_points ?? POINTS_PER_WIN, match.loss_points ?? 0];
/** Un match a un barème particulier (format libre) : autre chose que POINTS_PER_WIN au vainqueur et 0 au perdant. */
export const hasCustomScoring = (match: Match) => {
  const [win, loss] = matchPoints(match);
  return win !== POINTS_PER_WIN || loss !== 0;
};
/** « 3 pts », « 1 pt » (identique en français et en anglais). */
export const pointsLabel = (points: number) => `${points} ${Math.abs(points) > 1 ? "pts" : "pt"}`;
/**
 * Ligne de classement ; `points` est calculé par le serveur (victoires, ou valeur ajustée à la main), `bonus` est la part
 * des points venue des barèmes particuliers des matchs (format libre), au-delà du point de chaque victoire.
 */
export type StandingRow = { name: string; wins: number; losses: number; points?: number; bonus?: number };
/** Points d'une équipe ajustés à la main : ils remplacent les points calculés. */
export type PointsRow = { group_name: string; name: string; points: number };
export type GroupStanding = { group_name: string; rows: StandingRow[] };
export type Stage = {
  name: string;
  name_en: string | null;
  format: StageFormat;
  matches: Match[];
  /** Classement saisi à la main : remplace celui que les matchs permettent de calculer. */
  manual_standings: GroupStanding[];
  /** Points ajustés à la main, équipe par équipe (poules et championnat). */
  manual_points: PointsRow[];
  /** Format libre : position (0 = première) du championnat dont il alimente le classement ; null = classement propre. */
  counts_toward: number | null;
};
export type StageOut = Stage & { standings: GroupStanding[] };
/** Ligne du podium / classement ; `place_to` = fin d'une plage partagée (5 à 8 pour les quarts de finale). */
export type Result = { place: number; place_to: number | null; name: string; detail: string | null };
export type EventImage = { url: string; caption: string | null };
/** Logo et fiche d'un nom d'équipe cité dans les matchs (équipe du Cercle reconnue par son nom, ou logo saisi). */
export type TeamRef = { name: string; logo_url: string | null; team_slug: string | null; color: string | null };
/** Équipe inscrite à l'événement (saisie en administration), avec son logo propre s'il y en a un (équipe externe). */
export type Participant = { name: string; logo_url: string | null };
/** Prochain match planifié d'une compétition (bandeau, accueil). */
export type NextMatch = {
  starts_at: string;
  round_no: number;
  a_name: string | null;
  b_name: string | null;
  a_logo_url: string | null;
  b_logo_url: string | null;
  /** Couleur de l'équipe du Cercle (« #8c1f28 »), ou du logo d'une équipe externe ; null sans logo coloré. */
  a_color: string | null;
  b_color: string | null;
  best_of: BestOf | null;
};

/** Aperçu d'un événement (listes). Les noms suivent l'API (snake_case). */
export type EventSummary = {
  id: string;
  slug: string;
  type: EventType;
  title: string;
  title_en: string | null;
  summary: string | null;
  summary_en: string | null;
  game: string | null;
  location: string | null;
  cover_url: string | null;
  starts_at: string;
  ends_at: string | null;
  is_cancelled: boolean;
  phase: Phase;
  registration_status: RegistrationStatus | null;
  /** Lien du stream (live ou replay). */
  stream_url: string | null;
  has_bracket: boolean;
  has_results: boolean;
  /** Mis en avant en premier (réglage de l'administration, valable jusqu'à la fin de l'événement). */
  is_featured: boolean;
  /** Prochains matchs planifiés (5 au plus) : renseignés par les listes publiques. */
  next_matches: NextMatch[];
};
export type EventDetail = EventSummary & {
  body: string;
  body_en: string | null;
  prize: string | null;
  prize_en: string | null;
  registration_url: string | null;
  bracket_url: string | null;
  /** Règlement : texte (Markdown léger) et/ou lien vers un document externe. */
  rules: string | null;
  rules_en: string | null;
  rules_url: string | null;
  /** Règlement en PDF à télécharger (`/media/….pdf`). */
  rules_file_url: string | null;
  stages: StageOut[];
  results: Result[];
  images: EventImage[];
  teams: TeamRef[];
};
export type EventAdminSummary = EventSummary & { published_at: string | null; updated_at: string };
export type EventAdmin = EventDetail & {
  published_at: string | null;
  created_at: string;
  updated_at: string;
  participants: Participant[];
};

/** Contenu envoyé à la création / modification (les dates sont des ISO 8601 avec fuseau). */
export type EventInput = {
  title: string;
  title_en: string | null;
  type: EventType;
  summary: string | null;
  summary_en: string | null;
  body: string;
  body_en: string | null;
  game: string | null;
  location: string | null;
  prize: string | null;
  prize_en: string | null;
  cover_url: string | null;
  starts_at: string;
  ends_at: string | null;
  is_cancelled: boolean;
  registration_status: RegistrationStatus | null;
  registration_url: string | null;
  stream_url: string | null;
  bracket_url: string | null;
  rules: string | null;
  rules_en: string | null;
  rules_url: string | null;
  rules_file_url: string | null;
  is_featured: boolean;
  is_published: boolean;
  slug: string | null;
  stages: Stage[];
  results: Result[];
  images: EventImage[];
  participants: Participant[];
};
export type BracketRequest = { format: StageFormat; participants: string[]; groups: number; legs: 1 | 2 };

/** Textes à afficher selon la langue active : repli sur le FR si la version anglaise est vide. */
export const localizedEvent = (
  event: Pick<EventSummary, "title" | "title_en" | "summary" | "summary_en">,
  locale: Locale,
) => ({
  title: (locale === "en" && event.title_en) || event.title,
  summary: (locale === "en" && event.summary_en) || event.summary,
});
export const localizedEventDetail = (event: EventDetail, locale: Locale) => ({
  ...localizedEvent(event, locale),
  body: (locale === "en" && event.body_en) || event.body,
  prize: (locale === "en" && event.prize_en) || event.prize,
  rules: ((locale === "en" && event.rules_en) || event.rules || "").trim(),
});
export const localizedStageName = (stage: Pick<Stage, "name" | "name_en">, locale: Locale) =>
  (locale === "en" && stage.name_en) || stage.name;

/** Événement à mettre en avant : ni annulé ni terminé. */
export const isActive = (event: Pick<EventSummary, "is_cancelled" | "phase">) =>
  !event.is_cancelled && event.phase !== "past";

// --- Lecture publique ---
export type EventList = { items: EventSummary[]; total: number };
export type EventQuery = { phase?: Phase; type?: EventType; includeCancelled?: boolean; limit?: number; offset?: number };
export const listEvents = (query: EventQuery = {}) => {
  const params = new URLSearchParams();
  if (query.phase) params.set("phase", query.phase);
  if (query.type) params.set("type", query.type);
  if (query.includeCancelled === false) params.set("include_cancelled", "false");
  if (query.limit) params.set("limit", String(query.limit));
  if (query.offset) params.set("offset", String(query.offset));
  const search = params.toString();
  return api<EventList>(`/api/events${search ? `?${search}` : ""}`);
};
export const getEvent = (slug: string) => api<EventDetail>(`/api/events/${encodeURIComponent(slug)}`);

/**
 * Ce que met en avant l'accueil : les événements en cours et les prochains à venir (annulés
 * exclus) ; à défaut des deux, les derniers événements terminés.
 */
export async function getHighlights() {
  const [ongoing, upcoming] = await Promise.all([
    listEvents({ phase: "ongoing", includeCancelled: false }),
    listEvents({ phase: "upcoming", includeCancelled: false, limit: 4 }),
  ]);
  const quiet = ongoing.items.length + upcoming.items.length === 0;
  const recent = quiet ? (await listEvents({ phase: "past", includeCancelled: false, limit: 3 })).items : [];
  return { ongoing: ongoing.items, upcoming: upcoming.items, recent };
}

// --- Administration ---
export const adminListEvents = () => api<EventAdminSummary[]>("/api/admin/events");
export const adminGetEvent = (id: string) => api<EventAdmin>(`/api/admin/events/${id}`);
export const adminCreateEvent = (input: EventInput) =>
  api<EventAdmin>("/api/admin/events", { method: "POST", json: input });
export const adminUpdateEvent = (id: string, input: EventInput) =>
  api<EventAdmin>(`/api/admin/events/${id}`, { method: "PUT", json: input });
export const adminDeleteEvent = (id: string) => api<void>(`/api/admin/events/${id}`, { method: "DELETE" });
export const adminGenerateBracket = (request: BracketRequest) =>
  api<Match[]>("/api/admin/events/bracket", { method: "POST", json: request });
/** Recalcule un tableau (vainqueurs, qualifiés) sans l'enregistrer : appelé dès qu'un match est renseigné. */
export const adminPropagateBracket = (format: StageFormat, matches: Match[]) =>
  api<Match[]>("/api/admin/events/bracket/propagate", { method: "POST", json: { format, matches } });

/**
 * Durée d'un événement sans heure de fin, en heures. Miroir de DEFAULT_DURATION_HOURS côté
 * backend (services/events.py) : ne sert qu'à l'aperçu de l'administration, le statut réel est
 * calculé par le serveur.
 */
export const DEFAULT_DURATION_HOURS = 3;

export function computePhase(startsAt: Date, endsAt: Date | null, now = new Date()): Phase {
  if (startsAt > now) return "upcoming";
  const end = endsAt ?? new Date(startsAt.getTime() + DEFAULT_DURATION_HOURS * 3_600_000);
  return now < end ? "ongoing" : "past";
}
