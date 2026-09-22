import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { localizedEvent, type EventSummary } from "@/data/events";
import { useCarousel } from "@/hooks/useCarousel";
import { useHighlights, useNow } from "@/hooks/useEvents";
import { dayMonth, countdownParts } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Countdown, EventCover, EventWhen, PhaseBadge } from "./EventBits";

const AUTOPLAY_MS = 7000;

/** Événement en cours dans la carte du Hero : titre, date, lien vers sa page. */
function OngoingSlide({ event }: { event: EventSummary }) {
  const { t, locale } = useI18n();
  const { title } = localizedEvent(event, locale);
  return (
    <div>
      {/* L'affiche prime sur le jeu (League of Legends va de soi) : miniature seulement si elle existe. */}
      {event.cover_url && <EventCover event={event} className="mt-4 aspect-[16/8]" />}
      <h2 className={cn("font-display text-3xl leading-tight", event.cover_url ? "mt-5" : "mt-6")}>{title}</h2>
      <EventWhen event={event} className="mt-3 block text-sm text-muted-foreground" />
      <Link
        to={`/events/${event.slug}`}
        className="mt-6 inline-flex items-center gap-2 text-sm font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t.events.seeEvent}
        <ArrowUpRight className="size-4" />
      </Link>
    </div>
  );
}

/** Le prochain événement, en une ligne, sous la carte quand un autre est déjà en cours. */
function NextStrip({ event }: { event: EventSummary }) {
  const { t, locale } = useI18n();
  const now = useNow();
  const { title } = localizedEvent(event, locale);
  const { day, month } = dayMonth(event.starts_at, locale);
  const { days, hours } = countdownParts(new Date(event.starts_at).getTime() - now);
  return (
    <Link
      to={`/events/${event.slug}`}
      className="mt-3 flex items-center gap-3 border border-border bg-background p-3 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="w-9 shrink-0 text-center leading-none">
        <b className="block font-display text-lg">{day}</b>
        <small className="text-[9px] uppercase text-muted-foreground">{month}</small>
      </span>
      <span className="min-w-0">
        <small className="block text-[10px] font-semibold uppercase tracking-[.12em] text-muted-foreground">{t.events.next}</small>
        <span className="block truncate text-sm font-semibold">{title}</span>
      </span>
      <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
        {days > 0 ? `${days} ${t.days}` : `${hours} ${t.hours}`}
      </span>
    </Link>
  );
}

/**
 * Carte d'événement du Hero d'accueil : les événements en cours (carrousel s'il y en a plusieurs),
 * à défaut le prochain événement avec son compte à rebours. Chaque événement mène à sa page.
 */
export function HeroEvents() {
  const { t, locale } = useI18n();
  const reduce = useReducedMotion();
  const { ongoing, upcoming, ready } = useHighlights();
  const now = useNow();
  const carousel = useCarousel(ongoing.length, AUTOPLAY_MS);

  if (!ready)
    return <div className="h-72 animate-pulse border border-border bg-surface" role="status" aria-label={t.loading} />;

  const many = ongoing.length > 1;
  const current = ongoing[carousel.index];
  const next = upcoming[0];

  return (
    <>
      <div
        {...(current ? carousel.engagement : {})}
        aria-roledescription={current ? "carousel" : undefined}
        aria-label={current ? t.events.carousel.label : undefined}
        className={cn("border bg-surface p-5 sm:p-6", current ? "border-primary/60" : "border-border")}
      >
        <div className="flex items-center justify-between gap-3">
          {current ? (
            <PhaseBadge event={current} />
          ) : (
            <span className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">{t.events.next}</span>
          )}
          {many && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={carousel.prev}
                aria-label={t.events.carousel.prev}
                className="grid size-7 place-items-center rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="text-[11px] tabular-nums text-muted-foreground" aria-hidden="true">
                {carousel.index + 1}/{ongoing.length}
              </span>
              <button
                type="button"
                onClick={carousel.next}
                aria-label={t.events.carousel.next}
                className="grid size-7 place-items-center rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          )}
        </div>

        {current ? (
          <div aria-live={carousel.autoplaying ? "off" : "polite"}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={current.id}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0 }}
                transition={{ duration: reduce ? 0 : 0.24 }}
              >
                <OngoingSlide event={current} />
              </motion.div>
            </AnimatePresence>
          </div>
        ) : next ? (
          <>
            {next.cover_url && <EventCover event={next} className="mt-4 aspect-[16/8]" />}
            <h2 className={cn("font-display text-3xl leading-tight", next.cover_url ? "mt-5" : "mt-6")}>
              {localizedEvent(next, locale).title}
            </h2>
            <EventWhen event={next} className="mt-3 block text-sm text-muted-foreground" />
            <Countdown startsAt={next.starts_at} now={now} className="mt-6" />
            <Link
              to={`/events/${next.slug}`}
              className="mt-5 inline-flex items-center gap-2 text-sm font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t.events.seeEvent}
              <ArrowUpRight className="size-4" />
            </Link>
          </>
        ) : (
          <>
            <h2 className="mt-8 font-display text-3xl leading-tight">{t.events.heroNone}</h2>
            <Link
              to="/events"
              className="mt-6 inline-flex items-center gap-2 text-sm font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t.events.heroAll}
              <ArrowUpRight className="size-4" />
            </Link>
          </>
        )}
      </div>
      {current && next && <NextStrip event={next} />}
    </>
  );
}
