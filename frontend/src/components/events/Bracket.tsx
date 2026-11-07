import { useMemo } from "react";
import { Link } from "react-router-dom";
import { TeamMark } from "@/components/teams/TeamMark";
import { useI18n } from "@/contexts/AppProviders";
import type { Dictionary } from "@/i18n/translations";
import type { GroupStanding, Match, StageOut, TeamRef } from "@/data/events";
import { formatDayTitle, isAnnouncedMatch } from "@/lib/schedule";
import { cn } from "@/lib/utils";

/*
  Affichage d'une phase de compétition : arbre à élimination (directe ou double), poules avec
  classement. Les données viennent de l'API déjà calculées (vainqueurs avancés, classements) : ces
  composants ne font que les dessiner. Le tracé des liaisons de l'arbre est en CSS (`.bracket*`,
  styles/app.css) : chaque ronde est une colonne dont les matchs se répartissent sur la même
  hauteur, ce qui place naturellement chaque match entre les deux qui l'alimentent.
*/

type Rounds = Dictionary["events"]["rounds"];

function sideOf(match: Match, side: "a" | "b") {
  const name = side === "a" ? match.a_name : match.b_name;
  const score = side === "a" ? match.a_score : match.b_score;
  return { name, score, won: match.winner === side, lost: match.winner !== null && match.winner !== side };
}

function MatchSide({ name, score, won, lost }: ReturnType<typeof sideOf>) {
  const { t } = useI18n();
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 border-l-2 px-3 py-2 text-base",
        won ? "border-primary font-semibold" : "border-transparent",
        lost && "text-muted-foreground",
      )}
    >
      <span className={cn("truncate", !name && "text-muted-foreground/70")}>{name ?? t.events.tbd}</span>
      <span className="font-display text-2xl tabular-nums">{score ?? ""}</span>
    </div>
  );
}

/** Un match : deux lignes (équipe, score), le vainqueur marqué d'un trait rouge. */
export function MatchCard({ match, className }: { match: Match; className?: string }) {
  const { t } = useI18n();
  return (
    <div className={cn("w-full divide-y divide-border border border-border bg-surface", className)}>
      <MatchSide {...sideOf(match, "a")} />
      {match.is_bye ? (
        <div className="px-3 py-2 text-base italic text-muted-foreground/70">{t.events.bye}</div>
      ) : (
        <MatchSide {...sideOf(match, "b")} />
      )}
    </div>
  );
}

/** Nom de la ronde d'un arbre à élimination : Finale, Demi-finales, Quarts de finale, Tour n. */
function roundLabel(rounds: Rounds, side: "winners" | "losers", round: number, total: number): string {
  if (side === "losers") return rounds.losersRound.replace("%s", String(round));
  const fromEnd = total - round;
  if (fromEnd === 0) return rounds.final;
  if (fromEnd === 1) return rounds.semi;
  if (fromEnd === 2) return rounds.quarter;
  return rounds.round.replace("%s", String(round));
}

function groupByRound(matches: Match[]): [number, Match[]][] {
  const rounds = new Map<number, Match[]>();
  for (const match of [...matches].sort((a, b) => a.round_no - b.round_no || a.match_no - b.match_no))
    rounds.set(match.round_no, [...(rounds.get(match.round_no) ?? []), match]);
  return [...rounds.entries()];
}

/** Un tableau (vainqueurs ou perdants) : une colonne par ronde, reliées par des traits. */
function BracketTree({ matches, side, label }: { matches: Match[]; side: "winners" | "losers"; label: string }) {
  const { t } = useI18n();
  const rounds = groupByRound(matches);
  return (
    <div>
      <div className="bracket" role="group" aria-label={label} tabIndex={0}>
        {rounds.map(([round, items], index) => {
          const following = rounds[index + 1]?.[1].length;
          // Deux matchs alimentent un seul match de la ronde suivante (« pair »), ou chaque match
          // alimente le sien (« straight », tour où des perdants viennent se greffer).
          const flow = following === undefined ? "end" : following * 2 === items.length ? "pair" : following === items.length ? "straight" : "end";
          const before = index > 0 ? rounds[index - 1] : null;
          const from = before
            ? before[1].length === items.length * 2
              ? "pair"
              : before[1].length === items.length
                ? "straight"
                : "end"
            : "end";
          return (
            <div key={round} className="bracket-col" data-flow={flow} data-from={from}>
              <h4 className="bracket-round">{roundLabel(t.events.rounds, side, round, rounds.length)}</h4>
              <div className="bracket-slots">
                {items.map((match) => (
                  <div key={match.match_no} className="bracket-slot">
                    <MatchCard match={match} />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Phase à élimination directe ou double : tableau des vainqueurs, des perdants et grande finale. */
export function EliminationStage({ stage }: { stage: StageOut }) {
  const { t } = useI18n();
  const winners = stage.matches.filter((m) => m.bracket === "winners");
  const losers = stage.matches.filter((m) => m.bracket === "losers");
  const grandFinal = stage.matches.filter((m) => m.bracket === "final");
  const double = stage.format === "double_elimination";
  return (
    <div className="space-y-8">
      <p className="text-xs text-muted-foreground lg:hidden">{t.events.scrollHint}</p>
      <div>
        {double && <h4 className="mb-3 text-xs font-semibold uppercase tracking-[.12em]">{t.events.rounds.winnersBracket}</h4>}
        <BracketTree matches={winners} side="winners" label={t.events.rounds.winnersBracket} />
      </div>
      {losers.length > 0 && (
        <div>
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-[.12em]">{t.events.rounds.losersBracket}</h4>
          <BracketTree matches={losers} side="losers" label={t.events.rounds.losersBracket} />
        </div>
      )}
      {grandFinal.length > 0 && (
        <div className="max-w-[260px]">
          <h4 className="mb-3 text-xs font-semibold uppercase tracking-[.12em]">{t.events.rounds.grandFinal}</h4>
          <MatchCard match={grandFinal[0]} className="border-primary/60" />
        </div>
      )}
    </div>
  );
}

/** Médaillon, couleur et fiche d'une équipe du classement quand l'événement les connaît (équipe du Cercle, logo saisi). */
function StandingsTable({ standing, teams }: { standing: GroupStanding; teams?: TeamRef[] }) {
  const { t } = useI18n();
  const s = t.events.standings;
  const refs = useMemo(() => new Map((teams ?? []).map((team) => [team.name.toLowerCase(), team])), [teams]);
  const headers = [s.played, s.wins, s.losses, s.points];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[340px] border-collapse text-left text-base">
        <caption className="sr-only">{t.events.standingsCaption}</caption>
        <thead className="text-xs uppercase text-muted-foreground">
          <tr>
            <th scope="col" className="w-8 px-4 py-2">
              #
            </th>
            <th scope="col" className="px-3 py-2">
              {s.team}
            </th>
            {headers.map((header) => (
              <th key={header} scope="col" className="px-3 py-2 text-right">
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
                <td className="px-4 py-3 font-display text-lg tabular-nums text-muted-foreground">{index + 1}</td>
                <td className="px-3 py-3 font-medium">
                  {teams ? (
                    <span className="flex items-center gap-3">
                      <TeamMark team={{ name: row.name, logo_url: ref?.logo_url ?? null, color: ref?.color ?? null }} className="is-mini" />
                      {ref?.team_slug ? (
                        <Link to={`/equipes/${ref.team_slug}`} className="hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {row.name}
                        </Link>
                      ) : (
                        row.name
                      )}
                    </span>
                  ) : (
                    row.name
                  )}
                </td>
                {/* Pas de nul sur League of Legends : parties jouées = victoires + défaites. */}
                <td className="px-3 py-3 text-right font-display text-xl tabular-nums text-muted-foreground">{row.wins + row.losses}</td>
                <td className="px-3 py-3 text-right font-display text-xl tabular-nums">{row.wins}</td>
                <td className="px-3 py-3 text-right font-display text-xl tabular-nums text-muted-foreground">{row.losses}</td>
                {/* Les points ne suivent pas toujours les victoires : ceux du serveur, ajustés à la main le cas échéant. */}
                <td className="px-3 py-3 text-right font-display text-2xl tabular-nums">{row.points ?? row.wins}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Une équipe d'une rencontre de poule : médaillon du côté du score, nom vers l'extérieur. */
function GroupTeam({ name, team, won, lost, side }: { name: string | null; team: TeamRef | undefined; won: boolean; lost: boolean; side: "a" | "b" }) {
  const { t } = useI18n();
  return (
    <span className={cn("flex min-w-0 items-center gap-3", side === "a" && "flex-row-reverse text-right")}>
      {name && <TeamMark team={{ name, logo_url: team?.logo_url ?? null, color: team?.color ?? null }} className="is-mini" />}
      <span className={cn("truncate", won && "font-semibold", lost && "text-muted-foreground", !name && "text-muted-foreground/70")}>
        {name ?? t.events.tbd}
      </span>
    </span>
  );
}

/** Les rencontres d'une poule, ronde par ronde (« Journée n » en championnat, « Semaine n » en format libre). */
function GroupMatches({
  matches,
  roundTitle,
  teams,
  byDay = false,
}: {
  matches: Match[];
  roundTitle: string;
  teams?: TeamRef[];
  /** Format libre : les matchs d'une semaine sont rangés par journée (samedi, dimanche…). */
  byDay?: boolean;
}) {
  const { locale } = useI18n();
  const refs = useMemo(() => new Map((teams ?? []).map((team) => [team.name.toLowerCase(), team])), [teams]);
  return (
    <div className="space-y-5 p-4 sm:p-5">
      {groupByRound(matches).map(([round, items]) => (
        <div key={round}>
          <h5 className="mb-2 text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
            {roundTitle.replace("%s", String(round))}
          </h5>
          {(byDay ? matchesByDay(items) : [{ key: "", date: null, matches: items }]).map((day) => (
          <div key={day.key || "undated"} className={cn(byDay && "mb-3 last:mb-0")}>
          {day.date && (
            <h6 className="mb-2 text-[11px] text-muted-foreground first-letter:uppercase">{formatDayTitle(day.date, locale)}</h6>
          )}
          <ul className="space-y-2">
            {day.matches.map((match) => (
              <li key={match.match_no} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 text-base">
                <span className="flex justify-end">
                  <GroupTeam
                    name={match.a_name}
                    team={match.a_name ? refs.get(match.a_name.toLowerCase()) : undefined}
                    won={match.winner === "a"}
                    lost={match.winner === "b"}
                    side="a"
                  />
                </span>
                <span className="min-w-20 text-center font-display text-3xl tabular-nums">
                  {match.a_score === null || match.b_score === null ? "–" : `${match.a_score} – ${match.b_score}`}
                </span>
                <span className="flex justify-start">
                  <GroupTeam
                    name={match.b_name}
                    team={match.b_name ? refs.get(match.b_name.toLowerCase()) : undefined}
                    won={match.winner === "b"}
                    lost={match.winner === "a"}
                    side="b"
                  />
                </span>
              </li>
            ))}
          </ul>
          </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Les matchs d'une semaine par journée (jour du visiteur), dans l'ordre ; ceux sans date en dernier, sans titre. */
function matchesByDay(matches: Match[]): { key: string; date: Date | null; matches: Match[] }[] {
  const sorted = [...matches].sort(
    (a, b) =>
      Number(a.starts_at === null) - Number(b.starts_at === null) ||
      (a.starts_at ?? "").localeCompare(b.starts_at ?? "") ||
      a.match_no - b.match_no,
  );
  const days: { key: string; date: Date | null; matches: Match[] }[] = [];
  for (const match of sorted) {
    const date = match.starts_at ? new Date(match.starts_at) : null;
    const key = date ? `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}` : "";
    const last = days[days.length - 1];
    if (last?.key === key) last.matches.push(match);
    else days.push({ key, date, matches: [match] });
  }
  return days;
}

/**
 * Phase en poules, en championnat ou en format libre : d'abord le classement de chaque poule, puis, en dessous, les
 * rencontres ronde par ronde. En championnat et en format libre, seuls les matchs déjà annoncés (une date, un report ou
 * un résultat) sont listés : on ne connaît pas les suivants à l'avance. Un format libre rattaché à un championnat montre
 * le classement de ce championnat (`linkedName` : son nom).
 */
export function GroupStage({
  stage,
  teams,
  linkedName,
  fedBy,
}: {
  stage: StageOut;
  teams?: TeamRef[];
  /** Format libre : nom du championnat dont il alimente le classement. */
  linkedName?: string | null;
  /** Championnat : noms des phases en format libre qui comptent pour son classement. */
  fedBy?: string[];
}) {
  const { t } = useI18n();
  const league = stage.format === "league" || stage.format === "free";
  const roundTitle =
    stage.format === "free" ? t.events.planning.freeRound : league ? t.events.planning.round : t.events.rounds.roundRobin;
  const groupTitle = (name: string) =>
    !league && <h4 className="px-4 pt-4 font-display text-2xl">{t.events.groupLabel.replace("%s", name)}</h4>;
  const rounds = stage.standings
    .map((standing) => ({
      name: standing.group_name,
      matches: stage.matches.filter((m) => (m.group_name ?? "") === standing.group_name && (!league || isAnnouncedMatch(m))),
    }))
    .filter((group) => group.matches.length > 0);
  return (
    <div className="space-y-6">
      {linkedName && <p className="text-sm text-muted-foreground">{t.events.planning.countsToward.replace("%s", linkedName)}</p>}
      {fedBy && fedBy.length > 0 && (
        <p className="text-sm text-muted-foreground">{t.events.planning.fedBy.replace("%s", fedBy.join(", "))}</p>
      )}
      <div className={cn("grid gap-6", stage.standings.length > 1 && "lg:grid-cols-2")}>
        {stage.standings.map((standing) => (
          <section key={standing.group_name} className="border border-border bg-surface">
            {groupTitle(standing.group_name)}
            <div className="mt-2">
              <StandingsTable standing={standing} teams={teams} />
            </div>
          </section>
        ))}
      </div>
      {rounds.length > 0 && (
        <div className={cn("grid gap-6", rounds.length > 1 && "lg:grid-cols-2")}>
          {rounds.map((group) => (
            <section key={group.name} className="border border-border bg-surface">
              {groupTitle(group.name)}
              <GroupMatches matches={group.matches} roundTitle={roundTitle} teams={teams} byDay={stage.format === "free"} />
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
