import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Medal } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import type { TeamStanding } from "@/data/riot";
import { cn } from "@/lib/utils";

/*
  Les équipes en tête du classement, par LP SoloQ cumulés — un seul cadre pour
  tout le bloc (podium + reste du classement), même habillage que le podium d'un
  événement (jetons --color-medal-*), en escalier (2e à gauche, 1re au centre,
  3e à droite). Les places 4 à 8 suivent, en liste compacte.
*/

const ORDER: Record<number, string> = { 1: "md:order-2", 2: "md:order-1 md:mt-5", 3: "md:order-3 md:mt-5" };
const COMPACT_COUNT = 5;

export function TeamPodium({ standings }: { standings: TeamStanding[] }) {
  const { t } = useI18n();
  const ranked = standings.filter((team) => team.ranked_player_count > 0);
  const top = ranked.slice(0, 3);
  const rest = ranked.slice(3, 3 + COMPACT_COUNT);

  return (
    <div className="podium-frame">
      <h2 className="mb-5 flex items-center gap-2 font-display text-2xl sm:text-3xl">
        <Medal className="size-6 text-[var(--color-accent-gold)]" aria-hidden="true" />
        {t.ladderPage.podiumTitle}
      </h2>

      {top.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{t.ladderPage.podiumEmpty}</p>
      ) : (
        <>
          <div className="grid gap-2.5 sm:grid-cols-3 sm:items-start sm:gap-3">
            {top.map((team, index) => {
              const place = index + 1;
              return (
                <Link
                  key={team.team_id}
                  to={`/equipes/${team.slug}`}
                  data-place={place}
                  className={cn("podium-step flex flex-col p-4 transition-transform hover:-translate-y-0.5", ORDER[place])}
                  style={team.color ? ({ "--medal": team.color } as CSSProperties) : undefined}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="podium-medal font-display text-2xl leading-none" aria-hidden="true">
                      {place}
                    </span>
                    <Medal className="podium-medal size-6" aria-hidden="true" />
                  </div>
                  <div className="mt-3 flex items-center gap-2.5">
                    <span className="team-mark is-compact shrink-0">
                      {team.logo_url ? (
                        <img src={team.logo_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                      ) : (
                        <span className="font-display">{team.name.slice(0, 2).toUpperCase()}</span>
                      )}
                    </span>
                    <p className="line-clamp-2 font-display text-lg leading-tight sm:text-xl">{team.name}</p>
                  </div>
                  <p className="mt-2 text-xs font-semibold tabular-nums text-muted-foreground">
                    {t.ladderPage.podiumPoints.replace("%s", team.total_league_points.toLocaleString())}
                  </p>
                </Link>
              );
            })}
          </div>

          {rest.length > 0 && (
            <ol className="mt-4">
              {rest.map((team, index) => (
                <li key={team.team_id} className="mini-rank-row">
                  <span className="w-5 shrink-0 text-right font-display text-sm text-muted-foreground">{index + 4}</span>
                  <Link to={`/equipes/${team.slug}`} className="flex min-w-0 flex-1 items-center gap-2 hover:text-primary">
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: team.color ?? "var(--color-border)" }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-sm font-medium">{team.name}</span>
                  </Link>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {team.total_league_points} {t.lp}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}
