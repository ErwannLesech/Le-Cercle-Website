import { useMemo, useState } from "react";
import { BrushUnderline } from "@/components/ink/Ink";
import { EventBanner } from "@/components/events/EventBanner";
import { EventCard, EventRow } from "@/components/events/EventCards";
import { Reveal } from "@/components/home/HomeShared";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { EVENT_TYPES, type EventSummary, type EventType } from "@/data/events";
import { useEvents } from "@/hooks/useEvents";
import { usePageMeta } from "@/hooks/usePageMeta";
import { cn } from "@/lib/utils";

/** Événements passés montrés d'emblée, puis par paquets (« Afficher plus »). */
const PAST_PAGE_SIZE = 8;

const byStartAsc = (a: EventSummary, b: EventSummary) => a.starts_at.localeCompare(b.starts_at);
const byStartDesc = (a: EventSummary, b: EventSummary) => b.starts_at.localeCompare(a.starts_at);

function SectionTitle({ id, index, title, count }: { id: string; index: string; title: string; count: number }) {
  return (
    <div className="mb-8 flex items-center gap-4">
      <span className="font-display text-sm text-primary">{index}</span>
      <h2 id={id} className="font-display text-3xl sm:text-4xl">
        {title}
      </h2>
      <span className="h-px flex-1 bg-border" />
      <span className="text-xs tabular-nums text-muted-foreground">{count}</span>
    </div>
  );
}

export function Events() {
  const { t } = useI18n();
  usePageMeta(`${t.nav.events} — Le Cercle`, t.events.intro);
  const { events, error, loading, reload } = useEvents();
  const [type, setType] = useState<EventType | "all">("all");
  const [pastShown, setPastShown] = useState(PAST_PAGE_SIZE);

  const groups = useMemo(() => {
    const all = events ?? [];
    // Un événement annulé en cours de route rejoint les terminés : il ne doit pas faire la une.
    const ongoing = all.filter((e) => e.phase === "ongoing" && !e.is_cancelled).sort(byStartAsc);
    const filtered = type === "all" ? all : all.filter((e) => e.type === type);
    return {
      ongoing,
      upcoming: filtered.filter((e) => e.phase === "upcoming").sort(byStartAsc),
      past: filtered.filter((e) => e.phase === "past" || (e.phase === "ongoing" && e.is_cancelled)).sort(byStartDesc),
      types: EVENT_TYPES.filter((candidate) => all.some((e) => e.type === candidate)),
    };
  }, [events, type]);

  const pastVisible = groups.past.slice(0, pastShown);
  const isEmpty = events !== null && events.length === 0;
  const showFilter = events !== null && events.length > 0 && groups.types.length > 1;

  return (
    <main id="main-content" className="site-container py-16 sm:py-20">
      <header>
        <span className="text-xs font-semibold uppercase tracking-[.18em] text-primary">Le Cercle</span>
        <h1 className="mt-4 font-display text-5xl sm:text-7xl">{t.nav.events}</h1>
        <BrushUnderline className="mt-3 h-2 w-28 text-primary" />
        <p className="mt-6 max-w-xl text-muted-foreground">{t.events.intro}</p>
      </header>

      {/* Toujours présent (même vide) pour que l'arrivée d'un événement en cours soit annoncée. */}
      <div aria-live="polite" className={groups.ongoing.length > 0 ? "mt-12 sm:mt-16" : undefined}>
        {groups.ongoing.length > 0 && <EventBanner events={groups.ongoing} />}
      </div>

      {showFilter && (
        <div className="mt-14 flex flex-wrap gap-1 border-b border-border sm:mt-20" role="group" aria-label={t.events.typeFilterLabel}>
          {(["all", ...groups.types] as const).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={type === key}
              onClick={() => {
                setType(key);
                setPastShown(PAST_PAGE_SIZE);
              }}
              className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:font-medium aria-pressed:text-foreground"
            >
              {key === "all" ? t.events.all : t.events.typeFilters[key]}
            </button>
          ))}
        </div>
      )}

      <div className={cn("space-y-20", showFilter ? "mt-10" : "mt-14 sm:mt-20")} aria-busy={loading}>
        {loading && (
          <div className="animate-pulse space-y-4" role="status" aria-label={t.loading}>
            <div className="grid gap-4 md:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="aspect-[4/3] border border-border bg-secondary" />
              ))}
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="border border-border p-8 text-center">
            <p>{t.events.error}</p>
            <Button variant="outline" className="mt-4" onClick={reload}>
              {t.events.retry}
            </Button>
          </div>
        )}

        {isEmpty && <p className="border border-border p-10 text-center text-muted-foreground">{t.events.empty}</p>}

        {events && events.length > 0 && (
          <Reveal>
            <section aria-labelledby="upcoming-title">
              <SectionTitle id="upcoming-title" index="01" title={t.events.sections.upcoming} count={groups.upcoming.length} />
              {groups.upcoming.length === 0 ? (
                <p className="border border-border p-8 text-center text-sm text-muted-foreground">{t.events.emptySection}</p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {groups.upcoming.map((event, index) => (
                    <EventCard key={event.id} event={event} index={index} />
                  ))}
                </div>
              )}
            </section>
          </Reveal>
        )}

        {groups.past.length > 0 && (
          <Reveal>
            <section aria-labelledby="past-title">
              <SectionTitle id="past-title" index="02" title={t.events.sections.past} count={groups.past.length} />
              <div>
                {pastVisible.map((event, index) => {
                  const year = new Date(event.starts_at).getFullYear();
                  const newYear = index === 0 || year !== new Date(pastVisible[index - 1].starts_at).getFullYear();
                  return (
                    <div key={event.id}>
                      {newYear && (
                        <p className="border-b border-border pb-2 pt-6 font-display text-xl text-muted-foreground first:pt-0">
                          {year}
                        </p>
                      )}
                      <EventRow event={event} />
                    </div>
                  );
                })}
              </div>
              {groups.past.length > pastShown && (
                <div className="mt-6 text-center">
                  <Button variant="outline" onClick={() => setPastShown((n) => n + PAST_PAGE_SIZE)}>
                    {t.events.showMore}
                  </Button>
                </div>
              )}
            </section>
          </Reveal>
        )}
      </div>
    </main>
  );
}
