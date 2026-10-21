import { Link } from "react-router-dom";
import { LiveBadge } from "@/components/creators/CreatorCards";
import { TeamMark } from "@/components/teams/TeamMark";
import { useI18n } from "@/contexts/AppProviders";
import type { EventSummary, NextMatch } from "@/data/events";
import { fillTemplate } from "@/lib/format";
import { formatKickoffDay, formatTime } from "@/lib/schedule";
import { matchTintStyle } from "@/lib/teamStyle";
import { cn } from "@/lib/utils";

/**
 * Équipe d'un prochain match : médaillon et nom (« À déterminer » tant qu'elle n'est pas connue). Les deux côtés
 * sont des miroirs : le médaillon est toujours du côté de l'horaire central, le nom vers l'extérieur. Dans un
 * conteneur étroit (carte de l'accueil, mobile), le nom passe sous le médaillon.
 */
function Team({
  name,
  logo,
  color,
  side,
}: {
  name: string | null;
  logo: string | null;
  color: string | null;
  side: "a" | "b";
}) {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        "flex min-w-0 flex-col items-center gap-1 text-center @md:gap-3",
        side === "a" ? "@md:flex-row-reverse @md:text-right" : "@md:flex-row @md:text-left",
      )}
    >
      {name ? (
        <TeamMark team={{ name, logo_url: logo, color }} className="is-mini" />
      ) : (
        <span aria-hidden="true" className="size-9 shrink-0 rounded-full border border-dashed border-border" />
      )}
      <span className={cn("line-clamp-2 min-w-0 text-[13px] leading-tight @md:text-sm", !name && "text-muted-foreground")}>
        {name ?? t.events.tbd}
      </span>
    </span>
  );
}

/** Au centre de la ligne, à la place d'un « contre » répété : l'horaire du match (ou « En cours »), puis le format. */
function Kickoff({ match, live }: { match: NextMatch; live: boolean }) {
  const { t, locale } = useI18n();
  return (
    <div className="flex w-20 flex-col items-center text-center tabular-nums @md:w-28">
      {live ? (
        <LiveBadge label={t.events.planning.live} />
      ) : (
        <>
          <span className="text-[10px] font-semibold uppercase tracking-[.1em] text-muted-foreground">
            {formatKickoffDay(match.starts_at, locale)}
          </span>
          <time dateTime={match.starts_at} className="font-display text-2xl leading-none">
            {formatTime(match.starts_at, locale)}
          </time>
        </>
      )}
      {match.best_of && (
        <span className="mt-1 text-[10px] font-semibold uppercase tracking-[.1em] text-muted-foreground">
          {fillTemplate(t.events.planning.bestOf, match.best_of)}
        </span>
      )}
    </div>
  );
}

function Row({ match, now }: { match: NextMatch; now: number }) {
  const live = new Date(match.starts_at).getTime() <= now;
  const tint = matchTintStyle(match.a_color, match.b_color);
  return (
    <li
      style={tint}
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 px-3 py-3 @md:gap-x-4 @md:px-4",
        tint && "match-tint",
      )}
    >
      <Team name={match.a_name} logo={match.a_logo_url} color={match.a_color} side="a" />
      <Kickoff match={match} live={live} />
      <Team name={match.b_name} logo={match.b_logo_url} color={match.b_color} side="b" />
    </li>
  );
}

/**
 * Les prochains matchs d'une compétition en cours, en tête du bandeau des événements et de l'accueil.
 * Tout le bloc mène au planning de l'événement. Rien ne s'affiche sans match planifié.
 */
export function NextMatches({
  event,
  now,
  className,
}: {
  event: Pick<EventSummary, "slug" | "next_matches">;
  now: number;
  className?: string;
}) {
  const { t } = useI18n();
  if (event.next_matches.length === 0) return null;
  return (
    <div className={cn("@container", className)}>
      <div className="mb-2 text-[10px] font-semibold uppercase tracking-[.14em] text-muted-foreground">{t.events.planning.nextMatches}</div>
      <Link
        to={`/events/${event.slug}#schedule`}
        title={t.events.planning.seePlanning}
        className="block border border-border bg-surface transition-colors hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ul className="divide-y divide-border">
          {event.next_matches.map((match) => (
            <Row key={`${match.starts_at}-${match.a_name}-${match.b_name}`} match={match} now={now} />
          ))}
        </ul>
      </Link>
    </div>
  );
}
