import { useMemo, useRef, useState } from "react";
import { PageHero } from "@/components/da/PageHero";
import { SectionHead } from "@/components/da/SectionHead";
import { EventsScene } from "@/components/da/scenes";
import { EventBanner } from "@/components/events/EventBanner";
import { EventNCard, EventRow } from "@/components/events/EventCards";
import { DISCORD_URL } from "@/data/socials";
import { useI18n } from "@/contexts/AppProviders";
import { EVENT_TYPES, type EventSummary, type EventType } from "@/data/events";
import { useEvents } from "@/hooks/useEvents";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";

/** Événements passés montrés d'emblée, puis par paquets (« Afficher plus »). */
const PAST_PAGE_SIZE = 8;

const byStartAsc = (a: EventSummary, b: EventSummary) => a.starts_at.localeCompare(b.starts_at);
const byStartDesc = (a: EventSummary, b: EventSummary) => b.starts_at.localeCompare(a.starts_at);

export function Events() {
  const { t } = useI18n();
  usePageMeta(`${t.nav.events} - Le Cercle`, t.events.intro);
  const { events, error, loading, reload } = useEvents();
  const [type, setType] = useState<EventType | "all">("all");
  const [pastShown, setPastShown] = useState(PAST_PAGE_SIZE);
  const root = useRef<HTMLElement>(null);
  usePageMotion(root, [events?.length, type, pastShown]);

  const groups = useMemo(() => {
    const all = events ?? [];
    // Un événement annulé en cours de route rejoint les terminés : il ne doit pas faire la une.
    const ongoing = all.filter((e) => e.phase === "ongoing" && !e.is_cancelled).sort(byStartAsc);
    // Bandeau : les événements en cours, précédés de ceux que l'administration met en avant (même à venir).
    const featured = all.filter((e) => e.is_featured && e.phase !== "past" && !e.is_cancelled);
    const banner = [...ongoing, ...featured.filter((e) => e.phase === "upcoming")].sort(
      (a, b) => Number(b.is_featured) - Number(a.is_featured) || byStartAsc(a, b),
    );
    const filtered = type === "all" ? all : all.filter((e) => e.type === type);
    // Le bandeau met en avant, il ne retire rien des listes : un événement y figure aussi dans sa catégorie.
    return {
      ongoing: filtered.filter((e) => e.phase === "ongoing" && !e.is_cancelled).sort(byStartAsc),
      banner,
      upcoming: filtered.filter((e) => e.phase === "upcoming").sort(byStartAsc),
      past: filtered.filter((e) => e.phase === "past" || (e.phase === "ongoing" && e.is_cancelled)).sort(byStartDesc),
      types: EVENT_TYPES.filter((candidate) => all.some((e) => e.type === candidate)),
      anyComing: all.some((e) => e.phase === "upcoming" || (e.phase === "ongoing" && !e.is_cancelled)),
    };
  }, [events, type]);

  const pastVisible = groups.past.slice(0, pastShown);
  const isEmpty = events !== null && events.length === 0;
  const showFilter = events !== null && events.length > 0 && groups.types.length > 1;
  // Rien en cours ni à venir (aucun événement, ou seulement des passés) : l'état vide de la DA invite à suivre le Discord.
  const showEmptyState = isEmpty || (events !== null && !groups.anyComing);

  return (
    <main id="main-content" ref={root}>
      <PageHero
        scene={<EventsScene />}
        breadcrumb={t.nav.events}
        eyebrow={t.da.heroes.events.eyebrow}
        title={t.nav.events}
        lede={t.da.heroes.events.lede}
      />

      <section className="psec wrap" aria-busy={loading}>
        {/* Toujours présent (même vide) pour que l'arrivée d'un événement en cours soit annoncée. */}
        <div aria-live="polite">{groups.banner.length > 0 && <EventBanner events={groups.banner} />}</div>

        {loading && (
          <div className="ngrid" role="status" aria-label={t.loading}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="ncard skeleton" aria-hidden="true">
                <div className="thumb" />
                <div className="body">
                  <span className="sk-line w-1/3" />
                  <span className="sk-line h-6 w-3/4" />
                </div>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div role="alert" className="notice">
            <p>{t.events.error}</p>
            <button type="button" className="btn btn-ghost" onClick={reload}>
              {t.events.retry}
            </button>
          </div>
        )}

        {showEmptyState && (
          <div className="empty reveal">
            <div className="empty-copy">
              <p className="eyebrow">{t.da.events.emptyEyebrow}</p>
              <h2 className="display">{t.events.heroNone}</h2>
              <p>{t.da.events.emptyCopy}</p>
              <a className="btn btn-ink" href={DISCORD_URL} target="_blank" rel="noreferrer">
                {t.da.events.emptyCta}
              </a>
            </div>
            <div className="empty-art">
              <img className="float ink" src="/img/logo.webp" alt="" />
            </div>
          </div>
        )}

        {showFilter && (
          <div className="filters filters-events" role="group" aria-label={t.events.typeFilterLabel}>
            {(["all", ...groups.types] as const).map((key) => (
              <button
                key={key}
                type="button"
                className="chip"
                aria-pressed={type === key}
                onClick={() => {
                  setType(key);
                  setPastShown(PAST_PAGE_SIZE);
                }}
              >
                {key === "all" ? t.events.all : t.events.typeFilters[key]}
              </button>
            ))}
          </div>
        )}

        {groups.ongoing.length > 0 && (
          <section aria-labelledby="ongoing-title" className="event-block">
            <SectionHead id="ongoing-title" title={t.events.sections.ongoing}>
              <span className="shead-count">{groups.ongoing.length}</span>
            </SectionHead>
            <div className="ngrid">
              {groups.ongoing.map((event, index) => (
                <EventNCard key={event.id} event={event} index={index} />
              ))}
            </div>
          </section>
        )}

        {events && events.length > 0 && groups.anyComing && (groups.upcoming.length > 0 || groups.ongoing.length === 0) && (
          <section aria-labelledby="upcoming-title" className="event-block">
            <SectionHead id="upcoming-title" title={t.events.sections.upcoming}>
              <span className="shead-count">{groups.upcoming.length}</span>
            </SectionHead>
            {groups.upcoming.length === 0 ? (
              <p className="notice">{t.events.emptySection}</p>
            ) : (
              <div className="ngrid">
                {groups.upcoming.map((event, index) => (
                  <EventNCard key={event.id} event={event} index={index} />
                ))}
              </div>
            )}
          </section>
        )}

        {groups.past.length > 0 && (
          <section aria-labelledby="past-title" className="event-block">
            <SectionHead id="past-title" title={t.events.sections.past}>
              <span className="shead-count">{groups.past.length}</span>
            </SectionHead>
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
              <div className="more-row">
                <button type="button" className="btn btn-ghost" onClick={() => setPastShown((n) => n + PAST_PAGE_SIZE)}>
                  {t.events.showMore}
                </button>
              </div>
            )}
          </section>
        )}
      </section>
    </main>
  );
}
