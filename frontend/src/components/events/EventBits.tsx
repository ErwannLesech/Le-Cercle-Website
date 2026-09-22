import { useState } from "react";
import { Enso } from "@/components/ink/Ink";
import { LiveBadge } from "@/components/creators/CreatorCards";
import { useI18n } from "@/contexts/AppProviders";
import { type EventSummary } from "@/data/events";
import { countdownParts, formatEventWhen } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Statut de l'événement : « En cours » (pastille rouge qui bat), « À venir », « Terminé » ou « Annulé ». */
export function PhaseBadge({ event, className }: { event: Pick<EventSummary, "phase" | "is_cancelled">; className?: string }) {
  const { t } = useI18n();
  if (event.is_cancelled) return <span className={cn("status-chip line-through", className)}>{t.events.phases.cancelled}</span>;
  if (event.phase === "ongoing") return <LiveBadge className={className} label={t.events.phases.ongoing} />;
  return (
    <span className={cn("status-chip", event.phase === "upcoming" && "status-open", className)}>
      {t.events.phases[event.phase]}
    </span>
  );
}

export function TypeBadge({ type, className }: { type: EventSummary["type"]; className?: string }) {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        "inline-block rounded-sm border border-border px-2 py-1 text-[10px] font-semibold uppercase tracking-[.08em] text-muted-foreground",
        className,
      )}
    >
      {t.events.types[type]}
    </span>
  );
}

/** « Tournoi · League of Legends · En ligne » : les morceaux absents sont ignorés. */
export function EventMeta({ event, className }: { event: Pick<EventSummary, "type" | "game" | "location">; className?: string }) {
  const { t } = useI18n();
  const parts = [t.events.types[event.type], event.game, event.location].filter(Boolean);
  return (
    <p className={cn("text-[10px] font-semibold uppercase tracking-[.08em] text-muted-foreground", className)}>
      {parts.join(" · ")}
    </p>
  );
}

export function EventWhen({ event, className }: { event: Pick<EventSummary, "starts_at" | "ends_at">; className?: string }) {
  const { locale } = useI18n();
  return (
    <time dateTime={event.starts_at} className={cn("tabular-nums", className)}>
      {formatEventWhen(event.starts_at, event.ends_at, locale)}
    </time>
  );
}

/**
 * Visuel d'un événement : sa couverture si elle existe et charge, sinon un aplat « encre » avec le cercle
 * de la marque en filigrane (comme les actualités sans image).
 */
export function EventCover({
  event,
  index = 0,
  className,
}: {
  event: Pick<EventSummary, "cover_url">;
  index?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const showImage = event.cover_url && failed !== event.cover_url;
  return (
    <div className={cn("relative overflow-hidden border border-border", className)}>
      {showImage ? (
        <img
          src={event.cover_url ?? undefined}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(event.cover_url)}
          className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
      ) : (
        <div className={`news-visual news-visual-${(index % 3) + 1} relative size-full`}>
          <Enso className="absolute left-1/2 top-1/2 size-1/3 -translate-x-1/2 -translate-y-1/2 text-primary/15" />
        </div>
      )}
    </div>
  );
}

/** Compte à rebours jours / heures / minutes jusqu'à `startsAt`. */
export function Countdown({ startsAt, now, className }: { startsAt: string; now: number; className?: string }) {
  const { t } = useI18n();
  const { days, hours, minutes } = countdownParts(new Date(startsAt).getTime() - now);
  const cells = [
    [days, t.days],
    [hours, t.hours],
    [minutes, t.minutes],
  ] as const;
  return (
    <div className={cn("grid grid-cols-3 border-y border-border py-4 text-center tabular-nums", className)}>
      {cells.map(([value, label], index) => (
        <div key={label} className={index === 1 ? "border-x border-border" : undefined}>
          <b className="font-display text-3xl">{String(value).padStart(2, "0")}</b>
          <small className="block text-muted-foreground">{label}</small>
        </div>
      ))}
    </div>
  );
}
