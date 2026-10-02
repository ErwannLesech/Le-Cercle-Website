import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { localizedEvent, type EventSummary } from "@/data/events";
import { dayMonth } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EventCover, EventThumb, EventWhen, PhaseBadge, TypeBadge } from "./EventBits";

/** Pastilles « Bracket » / « Résultats » : ce qu'on trouvera sur la page de l'événement. */
export function ContentChips({ event }: { event: Pick<EventSummary, "has_bracket" | "has_results"> }) {
  const { t } = useI18n();
  if (!event.has_bracket && !event.has_results) return null;
  return (
    <>
      {event.has_bracket && <span className="status-chip">{t.events.hasBracket}</span>}
      {event.has_results && <span className="status-chip">{t.events.hasResults}</span>}
    </>
  );
}

export function RegistrationChip({ event }: { event: Pick<EventSummary, "registration_status" | "phase" | "is_cancelled"> }) {
  const { t } = useI18n();
  // Une inscription n'a de sens que pour ce qui n'a pas encore eu lieu.
  if (!event.registration_status || event.phase === "past" || event.is_cancelled) return null;
  return (
    <span className={cn("status-chip", event.registration_status === "open" && "status-open")}>
      {t.events.registration[event.registration_status]}
    </span>
  );
}

/** Carte d'un événement de la DA (`.ncard`, grille des événements à venir et panneau « À la une ») : toute la carte mène à sa page. */
export function EventNCard({ event, index = 0 }: { event: EventSummary; index?: number }) {
  const { t, locale } = useI18n();
  const { title, summary } = localizedEvent(event, locale);
  const live = event.phase === "ongoing" && !event.is_cancelled;
  const phase = event.is_cancelled ? t.events.phases.cancelled : t.events.phases[event.phase];
  return (
    <Link className="ncard" to={`/events/${event.slug}`} data-live={live || undefined}>
      <EventThumb event={event} index={index} />
      <div className="body">
        <span className="cat">
          <i aria-hidden="true" />
          {phase} · {t.events.types[event.type]}
        </span>
        <h3 className={cn(event.is_cancelled && "line-through")}>{title}</h3>
        <EventWhen event={event} className="when" />
        {summary && <p>{summary}</p>}
        <span className="chips">
          <RegistrationChip event={event} />
          <ContentChips event={event} />
        </span>
      </div>
    </Link>
  );
}

/**
 * Ligne d'un événement (frise des événements passés, liste de l'accueil) : date, affiche en
 * miniature, titre et repères. Le jeu n'est qu'une ligne discrète (la structure est orientée League
 * of Legends : ce n'est pas ce qui doit ressortir), l'affiche et les infos de l'événement passent avant.
 */
export function EventRow({ event }: { event: EventSummary }) {
  const { t, locale } = useI18n();
  const { title } = localizedEvent(event, locale);
  const { day, month } = dayMonth(event.starts_at, locale);
  const where = [event.game, event.location].filter(Boolean).join(" · ");
  return (
    <article className="group relative grid grid-cols-[58px_1fr] gap-4 border-b border-border py-5 sm:grid-cols-[72px_128px_1fr_auto] sm:items-center">
      <time dateTime={event.starts_at} className="text-center">
        <b className="block font-display text-3xl leading-none">{day}</b>
        <small className="text-[10px] uppercase text-muted-foreground">{month}</small>
      </time>
      <EventCover event={event} sizes="128px" className="hidden aspect-[16/10] sm:block" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display text-xl">
            <Link
              to={`/events/${event.slug}`}
              className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {title}
            </Link>
          </h3>
          <TypeBadge type={event.type} />
          {event.phase !== "past" && <PhaseBadge event={event} />}
          {event.phase === "past" && event.is_cancelled && <PhaseBadge event={event} />}
          <RegistrationChip event={event} />
          <ContentChips event={event} />
        </div>
        {where && <p className="mt-1.5 text-xs text-muted-foreground">{where}</p>}
      </div>
      <span className="col-start-2 inline-flex items-center gap-1 text-sm font-medium text-muted-foreground group-hover:text-foreground sm:col-auto">
        {t.events.seeEvent}
        <ArrowUpRight className="size-3.5" />
      </span>
    </article>
  );
}
