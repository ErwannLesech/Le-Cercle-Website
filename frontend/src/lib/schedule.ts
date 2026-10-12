import { isTableFormat, type Match, type StageFormat, type StageOut } from "@/data/events";
import { intlLocale } from "@/lib/format";

/*
  Planning d'une compétition : logique pure (regroupement par semaine et par jour, état d'un match),
  séparée de l'affichage (components/events/Schedule.tsx). Tout est calculé dans le fuseau du
  visiteur, comme les autres dates du site.
*/

/**
 * Un match planifié reste « en cours » ce nombre d'heures après son début, tant que son résultat n'est
 * pas saisi. Miroir de LIVE_WINDOW_HOURS côté backend (services/events.py).
 */
export const LIVE_WINDOW_HOURS = 4;

/** Un match avec la phase qui le porte (pour l'afficher sans repasser par les phases). */
export type PlannedMatch = Match & { stageName: string; stageFormat: StageFormat; stageIndex: number };

export type MatchState = "upcoming" | "live" | "finished" | "postponed" | "unscheduled";

export type PlanningDay = { key: string; date: Date; matches: PlannedMatch[] };
export type PlanningWeek = { key: string; days: PlanningDay[] };
export type Planning = {
  weeks: PlanningWeek[];
  /** Matchs reportés (nouvelle date à venir). Un match sans date et sans statut n'est simplement pas affiché. */
  pending: PlannedMatch[];
};

const pad = (n: number) => String(n).padStart(2, "0");
/** Jour calendaire local (« 2026-10-16 »), sert de clé de regroupement. */
const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Lundi 00:00 (heure locale) de la semaine de la date : une semaine de compétition va du lundi au dimanche. */
export function startOfWeek(date: Date): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

/** Tous les matchs jouables des phases (exempts écartés), avec le nom de leur phase. */
export function plannedMatches(stages: StageOut[]): PlannedMatch[] {
  return stages.flatMap((stage, stageIndex) =>
    stage.matches
      .filter((match) => !match.is_bye)
      .map((match) => ({ ...match, stageName: stage.name, stageFormat: stage.format, stageIndex })),
  );
}

/** Le planning existe dès qu'un match a une date ou est reporté. */
export const hasSchedule = (stages: StageOut[]) =>
  stages.some((stage) => stage.matches.some((match) => !match.is_bye && (match.starts_at !== null || match.status === "postponed")));

/** Match connu du public : une date, un report ou un résultat. Un match sans rien de cela n'est pas encore annoncé. */
export const isAnnouncedMatch = (match: Match) =>
  match.starts_at !== null || match.status === "postponed" || match.winner !== null || match.a_score !== null || match.b_score !== null;

export function matchState(match: Match, now: number): MatchState {
  if (match.status === "postponed") return "postponed";
  if (match.winner !== null) return "finished";
  if (match.starts_at === null) return "unscheduled";
  const start = new Date(match.starts_at).getTime();
  if (start > now) return "upcoming";
  return now < start + LIVE_WINDOW_HOURS * 3_600_000 ? "live" : "upcoming";
}

const byStart = (a: PlannedMatch, b: PlannedMatch) =>
  (a.starts_at ?? "").localeCompare(b.starts_at ?? "") ||
  a.stageIndex - b.stageIndex ||
  a.round_no - b.round_no ||
  a.match_no - b.match_no;

export function buildPlanning(matches: PlannedMatch[]): Planning {
  const dated = matches.filter((m) => m.starts_at !== null && m.status !== "postponed").sort(byStart);
  const pending = matches
    .filter((m) => m.status === "postponed")
    .sort((a, b) => a.stageIndex - b.stageIndex || a.round_no - b.round_no || a.match_no - b.match_no);

  const weeks = new Map<string, Map<string, PlanningDay>>();
  for (const match of dated) {
    const date = new Date(match.starts_at as string);
    const weekKey = dayKey(startOfWeek(date));
    const days = weeks.get(weekKey) ?? new Map<string, PlanningDay>();
    const key = dayKey(date);
    const day = days.get(key) ?? { key, date, matches: [] };
    day.matches.push(match);
    days.set(key, day);
    weeks.set(weekKey, days);
  }
  return {
    weeks: [...weeks.entries()].map(([key, days]) => ({ key, days: [...days.values()] })),
    pending,
  };
}

/**
 * Semaine à montrer d'emblée : la première où il reste un match à venir ou en cours, à défaut la dernière
 * (compétition terminée : on retombe sur les derniers résultats).
 */
export function currentWeekKey(weeks: PlanningWeek[], now: number): string | null {
  const open = weeks.find((week) =>
    week.days.some((day) => day.matches.some((match) => ["upcoming", "live"].includes(matchState(match, now)))),
  );
  return (open ?? weeks[weeks.length - 1])?.key ?? null;
}

/** « ven. 16 oct. » ou « 16 – 18 oct. » : les bornes d'une semaine de matchs. */
export function formatWeekRange(week: PlanningWeek, locale: "fr" | "en"): string {
  const first = week.days[0].date;
  const last = week.days[week.days.length - 1].date;
  const tag = intlLocale(locale);
  const short = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short" });
  if (dayKey(first) === dayKey(last)) return short.format(first);
  const sameMonth = first.getMonth() === last.getMonth();
  return sameMonth ? `${first.getDate()} – ${short.format(last)}` : `${short.format(first)} – ${short.format(last)}`;
}

/** « vendredi 16 octobre » : titre d'un jour du planning. */
export const formatDayTitle = (date: Date, locale: "fr" | "en") =>
  new Intl.DateTimeFormat(intlLocale(locale), { weekday: "long", day: "numeric", month: "long" }).format(date);

/** « 19:00 » : heure d'un match. */
export const formatTime = (iso: string, locale: "fr" | "en") =>
  new Intl.DateTimeFormat(intlLocale(locale), { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** « ven. 16 oct. · 19:00 » : date courte d'un prochain match (bandeau, accueil). */
export function formatKickoff(iso: string, locale: "fr" | "en"): string {
  const date = new Date(iso);
  const tag = intlLocale(locale);
  const day = new Intl.DateTimeFormat(tag, { weekday: "short", day: "numeric", month: "short" }).format(date);
  return `${day} · ${formatTime(iso, locale)}`;
}

/** Libellé de la ronde : « Journée 3 » en championnat ou en poules, rien pour un arbre (la phase suffit). */
export const isLeagueRound = (match: Pick<PlannedMatch, "stageFormat">) => isTableFormat(match.stageFormat);
