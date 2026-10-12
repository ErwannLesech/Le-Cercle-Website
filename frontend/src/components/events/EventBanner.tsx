import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { FaTwitch } from "react-icons/fa6";
import { ArrowUpRight, ChevronLeft, ChevronRight, MapPin, Pause, Play } from "lucide-react";
import { InkWash } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { localizedEvent, type EventSummary } from "@/data/events";
import { useCarousel } from "@/hooks/useCarousel";
import { useNow } from "@/hooks/useEvents";
import { cn } from "@/lib/utils";
import { MEDIA_SIZES } from "@/lib/mediaSrcSet";
import { EventCover, EventWhen, PhaseBadge, TypeBadge } from "./EventBits";
import { NextMatches } from "./NextMatches";

const AUTOPLAY_MS = 8000;

/**
 * Bandeau principal de la page Événements : les événements en cours, un par un (carrousel s'il y
 * en a plusieurs). Chaque diapositive mène à la page de l'événement.
 */
export function EventBanner({ events }: { events: EventSummary[] }) {
  const { t, locale } = useI18n();
  const reduce = useReducedMotion();
  const carousel = useCarousel(events.length, AUTOPLAY_MS);
  const now = useNow();
  const many = events.length > 1;
  const event = events[carousel.index];
  if (!event) return null;
  const { title, summary } = localizedEvent(event, locale);
  const position = t.events.carousel.position.replace("%s", String(carousel.index + 1)).replace("%s", String(events.length));

  return (
    <section
      aria-roledescription="carousel"
      aria-label={t.events.carousel.label}
      {...carousel.engagement}
      className="relative overflow-hidden border border-primary/60 bg-surface"
    >
      <InkWash />
      {/* Annoncé aux lecteurs d'écran seulement quand on change de diapositive à la main. */}
      <div aria-live={carousel.autoplaying ? "off" : "polite"} className="relative">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={event.id}
            role="group"
            aria-roledescription="slide"
            aria-label={many ? position : undefined}
            initial={reduce ? false : { opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? undefined : { opacity: 0, x: -24 }}
            transition={{ duration: reduce ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="grid gap-6 p-5 sm:p-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)] lg:items-center lg:gap-10 lg:p-10"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <PhaseBadge event={event} />
                <TypeBadge type={event.type} />
              </div>
              <h2 className="mt-5 font-display text-4xl leading-[.95] sm:text-5xl lg:text-6xl">{title}</h2>
              {summary && (
                <p className={cn("mt-4 max-w-prose leading-relaxed text-muted-foreground", event.next_matches.length > 0 ? "line-clamp-2" : "line-clamp-3")}>
                  {summary}
                </p>
              )}
              <div className="mt-5 space-y-1.5 text-sm">
                <EventWhen event={event} className="block font-medium" />
                {(event.game || event.location) && (
                  <p className="flex items-center gap-1.5 text-muted-foreground">
                    <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                    {[event.game, event.location].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
              <NextMatches event={event} now={now} className="mt-6 max-w-xl" />
              <div className="mt-7 flex flex-wrap gap-3">
                {/* `!` : la règle globale `a { color: inherit }` (theme.css) l'emporte sinon sur le texte du bouton. */}
                <Button asChild size="lg" className="text-primary-foreground!">
                  <Link to={`/events/${event.slug}`}>
                    {t.events.seeEvent}
                    <ArrowUpRight />
                  </Link>
                </Button>
                {event.stream_url && (
                  <Button asChild variant="outline" size="lg">
                    <a href={event.stream_url} target="_blank" rel="noopener" aria-label={`${t.events.watchLive} - ${t.external}`}>
                      <FaTwitch />
                      {t.events.watchLive}
                    </a>
                  </Button>
                )}
              </div>
            </div>
            <Link to={`/events/${event.slug}`} tabIndex={-1} aria-hidden="true" className="group block">
              <EventCover event={event} index={carousel.index} sizes={MEDIA_SIZES.feature} className="aspect-[16/9]" />
            </Link>
          </motion.div>
        </AnimatePresence>
      </div>

      {many && (
        <div className="relative flex items-center justify-between gap-4 border-t border-border px-5 py-3 sm:px-8">
          <div role="group" aria-label={t.events.carousel.label} className="flex items-center gap-1">
            <button
              type="button"
              onClick={carousel.prev}
              aria-label={t.events.carousel.prev}
              className="grid size-9 place-items-center rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              onClick={carousel.next}
              aria-label={t.events.carousel.next}
              className="grid size-9 place-items-center rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronRight className="size-5" />
            </button>
            <button
              type="button"
              onClick={carousel.togglePause}
              aria-label={carousel.paused ? t.events.carousel.play : t.events.carousel.pause}
              aria-pressed={carousel.paused}
              className="grid size-9 place-items-center rounded-sm text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {carousel.paused ? <Play className="size-4" /> : <Pause className="size-4" />}
            </button>
          </div>
          <div className="flex items-center gap-2" role="tablist" aria-label={t.events.carousel.label}>
            {events.map((item, i) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={i === carousel.index}
                aria-label={t.events.carousel.goTo.replace("%s", localizedEvent(item, locale).title)}
                onClick={() => carousel.go(i)}
                className={cn(
                  "h-1.5 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  i === carousel.index ? "w-8 bg-primary" : "w-4 bg-border hover:bg-muted-foreground",
                )}
              />
            ))}
          </div>
          <span className="hidden text-xs tabular-nums text-muted-foreground sm:block" aria-hidden="true">
            {position}
          </span>
        </div>
      )}
    </section>
  );
}
