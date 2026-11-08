import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { LiveBadge } from "@/components/creators/CreatorCards";
import { StandingPoints } from "@/components/events/Bracket";
import { TeamMark } from "@/components/teams/TeamMark";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { hasStandings, type EventDetail, type GroupStanding, type TeamRef } from "@/data/events";
import { useNow } from "@/hooks/useEvents";
import { fillTemplate } from "@/lib/format";
import { matchTintStyle } from "@/lib/teamStyle";
import {
  buildPlanning,
  currentWeekKey,
  formatDayTitle,
  formatTime,
  formatWeekRange,
  isLeagueRound,
  matchState,
  plannedMatches,
  type PlannedMatch,
} from "@/lib/schedule";
import { cn } from "@/lib/utils";

/*
  Planning d'une compétition, sur le modèle du calendrier de LoL Esports : une semaine à la fois, les
  matchs rangés par jour et par heure, avec les logos des équipes. Une fois joué, le match montre son
  score à la même place : le planning est aussi l'historique des résultats. Les noms d'équipes sont
  ceux des matchs ; leur logo et leur fiche viennent de `event.teams` (équipe du Cercle reconnue par
  son nom, ou logo saisi pour l'événement).
*/

type Refs = Map<string, TeamRef>;

function Side({
  name,
  refs,
  score,
  won,
  lost,
  reverse,
}: {
  name: string | null;
  refs: Refs;
  score: number | null;
  won: boolean;
  lost: boolean;
  /** Côté gauche d'un match sur grand écran : le médaillon est du côté du score. */
  reverse?: boolean;
}) {
  const { t } = useI18n();
  const ref = name ? refs.get(name.toLowerCase()) : undefined;
  const label = (
    <span className={cn("min-w-0 truncate text-base", won && "font-semibold", lost && "text-muted-foreground", !name && "text-muted-foreground/70")}>
      {name ?? t.events.tbd}
    </span>
  );
  return (
    <div className={cn("flex min-w-0 items-center gap-3", reverse && "sm:flex-row-reverse sm:text-right")}>
      {name ? (
        <TeamMark team={{ name, logo_url: ref?.logo_url ?? null, color: ref?.color ?? null }} className="is-mini" />
      ) : (
        <span aria-hidden="true" className="size-9 shrink-0 rounded-full border border-dashed border-border" />
      )}
      {ref?.team_slug ? (
        <Link to={`/equipes/${ref.team_slug}`} className="min-w-0 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {label}
        </Link>
      ) : (
        label
      )}
      {score !== null && (
        <span className={cn("ml-auto font-display text-xl tabular-nums sm:hidden", lost && "text-muted-foreground")}>{score}</span>
      )}
    </div>
  );
}

function MatchRow({ match, refs, now, showStage }: { match: PlannedMatch; refs: Refs; now: number; showStage: boolean }) {
  const { t, locale } = useI18n();
  const state = matchState(match, now);
  const hasScore = match.a_score !== null && match.b_score !== null;
  const round = isLeagueRound(match) ? fillTemplate(t.events.planning.round, match.round_no) : null;
  const meta = [showStage ? match.stageName : null, round].filter(Boolean).join(" · ");
  const time = match.starts_at && state !== "postponed" ? formatTime(match.starts_at, locale) : null;
  const bestOf = match.best_of ? fillTemplate(t.events.planning.bestOf, match.best_of) : null;
  // Sous le score, on garde l'heure à laquelle le match s'est joué ; sous l'horaire, seulement le format.
  const caption = (hasScore ? [time, bestOf] : [bestOf]).filter(Boolean).join(" · ");
  // Équipes du Cercle : leur couleur part du bord de la ligne et s'efface vers l'horaire central.
  const tint = matchTintStyle(
    match.a_name ? refs.get(match.a_name.toLowerCase())?.color : null,
    match.b_name ? refs.get(match.b_name.toLowerCase())?.color : null,
  );
  return (
    <li
      style={tint}
      className={cn(
        "grid gap-x-4 gap-y-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_7rem_minmax(0,1fr)] sm:items-center",
        tint && "match-tint",
        state === "live" && "bg-secondary",
      )}
    >
      {/* Sous 640 px, la ligne d'informations (horaire, format, pastilles) passe au-dessus des équipes. */}
      <div className="flex items-baseline justify-between gap-3 sm:hidden">
        <div className="flex items-baseline gap-2">
          <span className="font-display text-xl tabular-nums text-foreground">{time ?? "–"}</span>
          {bestOf && <span className="text-[10px] font-semibold uppercase tracking-[.1em] text-muted-foreground">{bestOf}</span>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <MatchBadges match={match} state={state} meta={meta} />
        </div>
      </div>
      <Side name={match.a_name} refs={refs} score={match.a_score} won={match.winner === "a"} lost={match.winner === "b"} reverse />
      {/* Au centre : le score une fois joué, sinon l'horaire (plutôt qu'un « contre » répété à chaque ligne). */}
      <div className="hidden flex-col items-center gap-1 text-center sm:flex">
        {hasScore ? (
          <span className="font-display text-2xl tabular-nums">
            <span className={cn(match.winner === "b" && "text-muted-foreground")}>{match.a_score}</span>
            <span className="mx-1.5 text-muted-foreground">–</span>
            <span className={cn(match.winner === "a" && "text-muted-foreground")}>{match.b_score}</span>
          </span>
        ) : (
          <span className={cn("font-display text-2xl tabular-nums", !time && "text-muted-foreground")}>{time ?? "–"}</span>
        )}
        {caption && <span className="text-[11px] font-semibold uppercase tracking-[.1em] text-muted-foreground tabular-nums">{caption}</span>}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <MatchBadges match={match} state={state} meta={meta} />
        </div>
      </div>
      <Side name={match.b_name} refs={refs} score={match.b_score} won={match.winner === "b"} lost={match.winner === "a"} />
    </li>
  );
}

/** Pastilles d'un match : en cours, reporté, forfait, puis la journée (ou la phase). */
function MatchBadges({ match, state, meta }: { match: PlannedMatch; state: ReturnType<typeof matchState>; meta: string }) {
  const { t } = useI18n();
  return (
    <>
      {state === "live" && <LiveBadge label={t.events.planning.live} />}
      {match.status === "postponed" && <span className="status-chip">{t.events.planning.postponed}</span>}
      {match.status === "forfeit" && <span className="status-chip">{t.events.planning.forfeit}</span>}
      {meta && <span className="text-[11px] text-muted-foreground">{meta}</span>}
    </>
  );
}

function MatchList({ matches, refs, now, showStage }: { matches: PlannedMatch[]; refs: Refs; now: number; showStage: boolean }) {
  return (
    <ul className="divide-y divide-border border border-border bg-surface">
      {matches.map((match) => (
        <MatchRow
          key={`${match.stageIndex}-${match.bracket}-${match.group_name}-${match.round_no}-${match.match_no}`}
          match={match}
          refs={refs}
          now={now}
          showStage={showStage}
        />
      ))}
    </ul>
  );
}

/**
 * Rappel du classement à côté du planning : rang, équipe, victoires, défaites, points. Le classement complet (parties
 * jouées, rencontres) reste dans l'onglet Bracket.
 */
function StandingsSummary({
  standings,
  refs,
  onSeeAll,
}: {
  standings: GroupStanding[];
  refs: Refs;
  onSeeAll?: () => void;
}) {
  const { t } = useI18n();
  const s = t.events.standings;
  const labelled = standings.length > 1;
  return (
    <section aria-labelledby="schedule-standings" className="border border-border bg-surface">
      <h3 id="schedule-standings" className="px-4 pt-4 font-display text-2xl">
        {t.events.planning.standings}
      </h3>
      {standings.map((standing) => (
        <div key={standing.group_name} className="mt-2 pb-2">
          {labelled && (
            <h4 className="px-4 pt-2 text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
              {t.events.groupLabel.replace("%s", standing.group_name)}
            </h4>
          )}
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">{t.events.standingsCaption}</caption>
            <thead className="text-xs uppercase text-muted-foreground">
              <tr>
                <th scope="col" className="w-10 py-1 pl-4 font-medium">
                  #
                </th>
                <th scope="col" className="px-2 py-1 font-medium">
                  {s.team}
                </th>
                {[s.wins, s.losses, s.points].map((header) => (
                  <th key={header} scope="col" className="px-2 py-1 text-right font-medium last:pr-4">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {standing.rows.map((row, index) => {
                const ref = refs.get(row.name.toLowerCase());
                return (
                  <tr key={row.name} className="border-t border-border">
                    <td className="py-2 pl-4 font-display text-lg tabular-nums text-muted-foreground">{index + 1}</td>
                    <td className="px-2 py-2">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <TeamMark team={{ name: row.name, logo_url: ref?.logo_url ?? null, color: ref?.color ?? null }} className="is-mini" />
                        {ref?.team_slug ? (
                          <Link to={`/equipes/${ref.team_slug}`} className="min-w-0 truncate hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            {row.name}
                          </Link>
                        ) : (
                          <span className="min-w-0 truncate">{row.name}</span>
                        )}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right font-display text-xl tabular-nums">{row.wins}</td>
                    <td className="px-2 py-2 text-right font-display text-xl tabular-nums text-muted-foreground">{row.losses}</td>
                    <td className="px-2 py-2 pr-4 text-right font-display text-2xl tabular-nums">
                      <StandingPoints row={row} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
      {onSeeAll && (
        <button
          type="button"
          onClick={onSeeAll}
          className="flex w-full items-center justify-end gap-1.5 border-t border-border px-4 py-3 text-sm font-medium hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t.events.planning.fullStandings}
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

export function Schedule({
  event,
  onSeeStandings,
}: {
  event: Pick<EventDetail, "stages" | "teams">;
  /** Ouvre l'onglet du classement complet (page de l'événement). */
  onSeeStandings?: () => void;
}) {
  const { t, locale } = useI18n();
  const now = useNow();
  const refs = useMemo<Refs>(() => new Map(event.teams.map((team) => [team.name.toLowerCase(), team])), [event.teams]);
  const planning = useMemo(() => buildPlanning(plannedMatches(event.stages)), [event.stages]);
  const showStage = new Set(plannedMatches(event.stages).map((match) => match.stageIndex)).size > 1;
  // Classement des phases en poules, en championnat ou en format libre, pour le rappel à côté du planning. Un format
  // libre rattaché à un championnat reprend le classement de celui-ci : il n'est pas répété.
  const standings = event.stages
    .filter((stage) => hasStandings(stage.format) && !(stage.format === "free" && stage.counts_toward !== null))
    .flatMap((stage) => stage.standings)
    .filter((standing) => standing.rows.length > 0);

  const [picked, setPicked] = useState<string | null>(null);
  const autoKey = currentWeekKey(planning.weeks, now);
  const activeKey = planning.weeks.some((week) => week.key === picked) ? picked : autoKey;
  const index = planning.weeks.findIndex((week) => week.key === activeKey);
  const week = planning.weeks[index];

  if (!week && planning.pending.length === 0) return <p className="text-muted-foreground">{t.events.planning.empty}</p>;

  const go = (step: -1 | 1) => setPicked(planning.weeks[index + step]?.key ?? activeKey);

  return (
    <div className={cn(standings.length > 0 && "gap-10 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start")}>
      <div className="min-w-0 space-y-10">
        {week && (
          <div className="space-y-8">
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4"
              role="group"
              aria-label={t.events.planning.weekNav}
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => go(-1)}
                  disabled={index <= 0}
                  aria-label={t.events.planning.prevWeek}
                  className="grid size-9 place-items-center rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 disabled:hover:text-inherit"
                >
                  <ChevronLeft className="size-5" />
                </button>
                <p className="min-w-40 text-center" aria-live="polite">
                  <span className="block font-display text-2xl">{formatWeekRange(week, locale)}</span>
                  <span className="block text-[11px] text-muted-foreground">
                    {fillTemplate(t.events.planning.weekCount, index + 1, planning.weeks.length)}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => go(1)}
                  disabled={index >= planning.weeks.length - 1}
                  aria-label={t.events.planning.nextWeek}
                  className="grid size-9 place-items-center rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 disabled:hover:text-inherit"
                >
                  <ChevronRight className="size-5" />
                </button>
              </div>
              {autoKey && activeKey !== autoKey && (
                <Button type="button" variant="outline" size="sm" onClick={() => setPicked(null)}>
                  {t.events.planning.current}
                </Button>
              )}
            </div>

            {week.days.map((day) => (
              <section key={day.key} aria-labelledby={`day-${day.key}`}>
                <h3 id={`day-${day.key}`} className="mb-3 font-display text-2xl first-letter:uppercase">
                  {formatDayTitle(day.date, locale)}
                </h3>
                <MatchList matches={day.matches} refs={refs} now={now} showStage={showStage} />
              </section>
            ))}
          </div>
        )}

        {planning.pending.length > 0 && (
          <section aria-labelledby="schedule-pending">
            <h3 id="schedule-pending" className="font-display text-2xl">
              {t.events.planning.pending}
            </h3>
            <p className="mb-3 mt-1 text-sm text-muted-foreground">{t.events.planning.pendingHint}</p>
            <MatchList matches={planning.pending} refs={refs} now={now} showStage={showStage} />
          </section>
        )}
      </div>
      {standings.length > 0 && (
        <aside className="mt-10 lg:sticky lg:top-24 lg:mt-0">
          <StandingsSummary standings={standings} refs={refs} onSeeAll={onSeeStandings} />
        </aside>
      )}
    </div>
  );
}
