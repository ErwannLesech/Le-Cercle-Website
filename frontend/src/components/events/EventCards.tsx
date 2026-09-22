import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { localizedEvent, type EventSummary } from "@/data/events";
import { dayMonth } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EventCover, EventMeta, EventWhen, PhaseBadge, TypeBadge } from "./EventBits";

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

/** Carte d'un événement (grille des événements à venir) ; toute la carte mène à sa page. */
export function EventCard({ event, index = 0 }: { event: EventSummary; index?: number }) {
  const { locale } = useI18n();
  const { title, summary } = localizedEvent(event, locale);
  return (
    <article
      className={cn(
        "group relative flex flex-col border bg-surface transition-colors hover:border-foreground",
        event.phase === "ongoing" && !event.is_cancelled ? "border-primary/60" : "border-border",
      )}
    >
      <EventCover event={event} index={index} className="aspect-[16/9] border-0 border-b" />
      <div className="flex flex-1 flex-col p-5">
        <div className="flex flex-wrap items-center gap-2">
          <PhaseBadge event={event} />
          <RegistrationChip event={event} />
        </div>
        <EventMeta event={event} className="mt-4" />
        <h3 className="mt-2 font-display text-2xl leading-tight">
          <Link
            to={`/events/${event.slug}`}
            className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {title}
          </Link>
        </h3>
        <EventWhen event={event} className="mt-2 block text-sm text-muted-foreground" />
        {summary && <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{summary}</p>}
        <div className="mt-auto flex items-center justify-between gap-3 pt-5">
          <span className="flex flex-wrap gap-2">
            <ContentChips event={event} />
          </span>
          <ArrowUpRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary"
          />
        </div>
      </div>
    </article>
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
      <EventCover event={event} className="hidden aspect-[16/10] sm:block" />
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
