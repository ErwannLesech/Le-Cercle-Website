import { Link } from "react-router-dom";
import { LiveBadge } from "@/components/creators/CreatorCards";
import { TeamMark } from "@/components/teams/TeamMark";
import { useI18n } from "@/contexts/AppProviders";
import type { EventSummary, NextMatch } from "@/data/events";
import { fillTemplate } from "@/lib/format";
import { formatKickoff } from "@/lib/schedule";
import { matchTintStyle } from "@/lib/teamStyle";
import { cn } from "@/lib/utils";

/** Équipe d'un prochain match : médaillon puis nom (« À déterminer » tant qu'elle n'est pas connue). */
function Team({ name, logo, color }: { name: string | null; logo: string | null; color: string | null }) {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 items-center gap-2">
      {name ? (
        <TeamMark team={{ name, logo_url: logo, color }} className="is-mini" />
      ) : (
        <span aria-hidden="true" className="size-9 shrink-0 rounded-full border border-dashed border-border" />
      )}
      <span className={cn("min-w-0 truncate", !name && "text-muted-foreground")}>{name ?? t.events.tbd}</span>
    </span>
  );
}

function Row({ match, now }: { match: NextMatch; now: number }) {
  const { t, locale } = useI18n();
  const live = new Date(match.starts_at).getTime() <= now;
  const tint = matchTintStyle(match.a_color, match.b_color);
  return (
    <li
      style={tint}
      className={cn("grid gap-x-3 gap-y-1 px-3 py-2 text-sm sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:items-center", tint && "match-tint")}
    >
      <div className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
        {live ? <LiveBadge label={t.events.planning.live} /> : <time dateTime={match.starts_at}>{formatKickoff(match.starts_at, locale)}</time>}
        {match.best_of && <span className="text-[10px] font-semibold uppercase tracking-[.1em]">{fillTemplate(t.events.planning.bestOf, match.best_of)}</span>}
      </div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <Team name={match.a_name} logo={match.a_logo_url} color={match.a_color} />
        <span className="text-[10px] font-semibold uppercase tracking-[.14em] text-muted-foreground">{t.events.planning.versus}</span>
        <Team name={match.b_name} logo={match.b_logo_url} color={match.b_color} />
      </div>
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
    <div className={className}>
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
