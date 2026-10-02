import { useState } from "react";
import { inkThumb } from "@/lib/inkThumb";
import { LiveBadge } from "@/components/creators/CreatorCards";
import { useI18n } from "@/contexts/AppProviders";
import { type EventSummary } from "@/data/events";
import { countdownParts, formatEventDuration, formatEventWhen } from "@/lib/format";
import { MEDIA_SIZES, mediaSrcSet } from "@/lib/mediaSrcSet";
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

/** Date, heures et durée d'un événement ; la durée est plus discrète que la date. */
export function EventWhen({ event, className }: { event: Pick<EventSummary, "starts_at" | "ends_at">; className?: string }) {
  const { locale } = useI18n();
  const duration = formatEventDuration(event.starts_at, event.ends_at, locale);
  return (
    <time dateTime={event.starts_at} className={cn("tabular-nums", className)}>
      {formatEventWhen(event.starts_at, event.ends_at, locale)}
      {duration && <span className="ml-2 font-normal opacity-60">· {duration}</span>}
    </time>
  );
}

/**
 * Visuel d'un événement : sa couverture si elle existe et charge, sinon une vignette d'encre du kit (comme les
 * actualités sans image). `fit` : la vignette d'encre est un dessin sur fond transparent, posé sur un aplat clair.
 */
export function EventCover({
  event,
  index = 0,
  className,
  sizes = MEDIA_SIZES.card,
}: {
  event: Pick<EventSummary, "cover_url">;
  index?: number;
  className?: string;
  /** Part de l'écran prise par l'image (attribut `sizes`), pour que le navigateur choisisse la bonne déclinaison. */
  sizes?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const showImage = event.cover_url && failed !== event.cover_url;
  return (
    <div className={cn("relative overflow-hidden border border-border bg-[var(--color-bg-2)]", className)}>
      {showImage ? (
        <img
          src={event.cover_url ?? undefined}
          srcSet={mediaSrcSet(event.cover_url)}
          sizes={sizes}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(event.cover_url)}
          className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
      ) : (
        <img className="ink size-full object-cover" src={inkThumb(index + 3)} alt="" loading="lazy" />
      )}
    </div>
  );
}

/** Vignette d'une carte `.ncard` : couverture, sinon vignette d'encre. */
export function EventThumb({ event, index = 0 }: { event: Pick<EventSummary, "cover_url">; index?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const showImage = event.cover_url && failed !== event.cover_url;
  return (
    <div className="thumb">
      {showImage ? (
        <img
          src={event.cover_url ?? undefined}
          srcSet={mediaSrcSet(event.cover_url)}
          sizes={MEDIA_SIZES.card}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(event.cover_url)}
        />
      ) : (
        <img className="ink" src={inkThumb(index + 3)} alt="" loading="lazy" />
      )}
    </div>
  );
}

/**
 * Temps avant le début, en une phrase plutôt qu'en tableau : « Début dans 3 j 4 h ». On ne garde
 * que les deux unités utiles (jours + heures, puis heures + minutes, puis minutes), les chiffres
 * en grand et les unités en discret.
 */
export function Countdown({ startsAt, now, className }: { startsAt: string; now: number; className?: string }) {
  const { t } = useI18n();
  const { days, hours, minutes } = countdownParts(new Date(startsAt).getTime() - now);
  const parts: [number, string][] =
    days > 0
      ? [[days, t.days], [hours, t.hours]]
      : hours > 0
        ? [[hours, t.hours], [minutes, t.minutes]]
        : [[minutes, t.minutes]];
  return (
    <p className={cn("flex flex-wrap items-baseline gap-x-4 gap-y-1", className)}>
      <span className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">{t.events.startsIn}</span>
      <span className="flex items-baseline gap-3 tabular-nums">
        {parts.map(([value, label]) => (
          <span key={label} className="flex items-baseline gap-1">
            <b className="font-display text-3xl font-normal leading-none">{value}</b>
            <span className="text-sm text-muted-foreground">{label}</span>
          </span>
        ))}
      </span>
    </p>
  );
}
