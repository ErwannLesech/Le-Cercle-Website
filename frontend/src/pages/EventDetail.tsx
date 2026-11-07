import { Link, useLocation, useParams } from "react-router-dom";
import { FaTwitch } from "react-icons/fa6";
import { ArrowUpRight, CalendarDays, Download, Gamepad2, MapPin, Trophy } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { EliminationStage, GroupStage } from "@/components/events/Bracket";
import { MEDIA_SIZES } from "@/lib/mediaSrcSet";
import { ORGANIZATION_ID, SITE_URL, absoluteUrl, clip } from "@/lib/seo";
import { Countdown, EventCover, EventWhen, PhaseBadge, TypeBadge } from "@/components/events/EventBits";
import { RegistrationChip } from "@/components/events/EventCards";
import { EventGallery, ResultsBlock } from "@/components/events/ResultsAndGallery";
import { Schedule } from "@/components/events/Schedule";
import { RichText } from "@/components/news/RichText";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { getEvent, hasStandings, localizedEventDetail, localizedStageName, type EventDetail as EventDetailData } from "@/data/events";
import { ApiError } from "@/data/http";
import { useNow } from "@/hooks/useEvents";
import { usePageMeta, useNoIndex } from "@/hooks/usePageMeta";
import { usePolled } from "@/hooks/usePolled";
import { hasSchedule } from "@/lib/schedule";

/** Scores et prochain tour changent pendant l'événement : la page se relit chaque minute. */
const REFRESH_MS = 60_000;

/** Onglets de la page, dans l'ordre où on les lit : présentation, règlement, planning, tableau, issue. */
const SECTION_ORDER = ["about", "rules", "schedule", "bracket", "results", "gallery"] as const;
type SectionKey = (typeof SECTION_ORDER)[number];
const isSectionKey = (value: string): value is SectionKey => (SECTION_ORDER as readonly string[]).includes(value);

/**
 * Règlement : le texte saisi (Markdown léger) et/ou un bouton vers un document hébergé ailleurs
 * (Google Doc, PDF…). Avec le seul lien, une phrase explique ce que mène le bouton.
 */
function RulesBlock({ text, url, file }: { text: string; url: string | null; file: string | null }) {
  const { t } = useI18n();
  const hasLinks = url !== null || file !== null;
  return (
    <div>
      {text && (
        <div className="prose-cercle">
          <RichText source={text} />
        </div>
      )}
      {hasLinks && (
        <div className={text ? "mt-10 border-t border-border pt-6" : undefined}>
          {!text && <p className="mb-4 text-muted-foreground">{t.events.rulesOnline}</p>}
          <div className="flex flex-wrap gap-3">
            {/* `!` : la règle globale `a { color: inherit }` (theme.css) l'emporte sinon sur le texte du bouton. */}
            {file && (
              <Button asChild size="lg" variant={text ? "outline" : "default"} className={text ? undefined : "text-primary-foreground!"}>
                <a href={file} download>
                  {t.events.rulesDownload}
                  <Download />
                </a>
              </Button>
            )}
            {url && (
              <Button asChild size="lg" variant={text || file ? "outline" : "default"} className={text || file ? undefined : "text-primary-foreground!"}>
                <a href={url} target="_blank" rel="noopener" aria-label={`${t.events.rulesOpen} - ${t.external}`}>
                  {t.events.rulesOpen}
                  <ArrowUpRight />
                </a>
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Onglets de l'événement (un panneau à la fois). L'onglet ouvert se retrouve dans l'adresse
 * (`#schedule`, `#rules`…) : le bandeau et l'accueil renvoient ainsi directement au planning.
 */
function SectionTabs({
  sections,
  label,
  current,
  onSelect,
  children,
}: {
  sections: { key: SectionKey; label: string }[];
  label: string;
  current: SectionKey;
  onSelect: (key: SectionKey) => void;
  children: ReactNode;
}) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const index = sections.findIndex((section) => section.key === current);
    const next = (index + step + sections.length) % sections.length;
    onSelect(sections[next].key);
    tabs.current[next]?.focus();
  }
  return (
    <div>
      {sections.length > 1 && (
        <div role="tablist" aria-label={label} className="flex flex-wrap border-b border-border">
          {sections.map((section, index) => (
            <button
              key={section.key}
              ref={(node) => {
                tabs.current[index] = node;
              }}
              id={`tab-${section.key}`}
              type="button"
              role="tab"
              aria-selected={section.key === current}
              aria-controls={`panel-${section.key}`}
              tabIndex={section.key === current ? 0 : -1}
              onClick={() => onSelect(section.key)}
              onKeyDown={onKeyDown}
              className={cn(
                "relative px-4 py-3 font-display text-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                section.key === current ? "text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {section.label}
              {section.key === current && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-primary" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
      <div
        role={sections.length > 1 ? "tabpanel" : undefined}
        id={`panel-${current}`}
        aria-labelledby={sections.length > 1 ? `tab-${current}` : undefined}
        className={sections.length > 1 ? "mt-8" : undefined}
      >
        {children}
      </div>
    </div>
  );
}

function InfoRow({ icon: Icon, label, children }: { icon: typeof MapPin; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0">
        <dt className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">{label}</dt>
        <dd className="mt-0.5 text-base">{children}</dd>
      </div>
    </div>
  );
}

/** Bandeau d'information : quand, où, dotation, compte à rebours et boutons d'action. */
function InfoBar({ event, prize }: { event: EventDetailData; prize: string | null }) {
  const { t } = useI18n();
  const now = useNow();
  const upcoming = event.phase === "upcoming" && !event.is_cancelled;
  const canRegister = event.registration_status === "open" && event.registration_url && event.phase !== "past" && !event.is_cancelled;
  return (
    <div className="grid gap-6 border border-border bg-surface p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-10">
      <dl className="grid gap-5 sm:grid-cols-2 xl:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <InfoRow icon={CalendarDays} label={t.events.meta.date}>
          <EventWhen event={event} />
        </InfoRow>
        {event.location && (
          <InfoRow icon={MapPin} label={t.events.meta.location}>
            {event.location}
          </InfoRow>
        )}
        {event.game && (
          <InfoRow icon={Gamepad2} label={t.events.meta.game}>
            {event.game}
          </InfoRow>
        )}
        {prize && (
          <InfoRow icon={Trophy} label={t.events.meta.prize}>
            {prize}
          </InfoRow>
        )}
      </dl>

      {(upcoming || canRegister || event.registration_status || event.stream_url) && (
        <div className="grid gap-3 lg:w-72">
          {upcoming && <Countdown startsAt={event.starts_at} now={now} />}
          {/* `!` : la règle globale `a { color: inherit }` (theme.css) l'emporte sinon sur le texte du bouton. */}
          {canRegister && event.registration_url && (
            <Button asChild size="lg" className="text-primary-foreground!">
              <a href={event.registration_url} target="_blank" rel="noopener" aria-label={`${t.events.register} - ${t.external}`}>
                {t.events.register}
                <ArrowUpRight />
              </a>
            </Button>
          )}
          {event.registration_status && !canRegister && (
            <div className="flex justify-center">
              <RegistrationChip event={event} />
            </div>
          )}
          {event.stream_url && (
            <Button asChild variant="outline">
              <a
                href={event.stream_url}
                target="_blank"
                rel="noopener"
                aria-label={`${event.phase === "past" ? t.events.watchReplay : t.events.watchLive} - ${t.external}`}
              >
                <FaTwitch />
                {event.phase === "past" ? t.events.watchReplay : t.events.watchLive}
              </a>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Une phase à la fois (poules, bracket, playoffs…) derrière des onglets de gauche à droite,
 * dans l'ordre de la compétition, plutôt que toutes empilées. Une phase unique s'affiche seule.
 */
function StageTabs({
  stages,
  allStages,
  teams,
}: {
  stages: EventDetailData["stages"];
  /** Toutes les phases de l'événement : un format libre y retrouve le championnat qu'il alimente (`counts_toward`). */
  allStages: EventDetailData["stages"];
  teams: EventDetailData["teams"];
}) {
  const { locale } = useI18n();
  const [selected, setSelected] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.min(selected, stages.length - 1);
  const stage = stages[current];
  if (!stage) return null;

  const linked = stage.format === "free" && stage.counts_toward !== null ? allStages[stage.counts_toward] : undefined;
  const position = allStages.indexOf(stage);
  const fedBy = allStages
    .filter((other) => other.format === "free" && other.counts_toward === position)
    .map((other) => localizedStageName(other, locale));
  const content = hasStandings(stage.format) ? (
    <GroupStage stage={stage} teams={teams} linkedName={linked ? localizedStageName(linked, locale) : null} fedBy={fedBy} />
  ) : (
    <EliminationStage stage={stage} />
  );
  if (stages.length === 1) return content;

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (current + step + stages.length) % stages.length;
    setSelected(next);
    tabs.current[next]?.focus();
  }

  return (
    <div>
      <div role="tablist" className="flex flex-wrap border-b border-border">
        {stages.map((item, index) => (
          <button
            key={`${item.name}-${index}`}
            ref={(node) => {
              tabs.current[index] = node;
            }}
            id={`stage-tab-${index}`}
            type="button"
            role="tab"
            aria-selected={index === current}
            aria-controls="stage-panel"
            tabIndex={index === current ? 0 : -1}
            onClick={() => setSelected(index)}
            onKeyDown={onKeyDown}
            className={cn(
              "relative px-4 py-3 font-display text-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              index === current ? "text-primary" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {localizedStageName(item, locale)}
            {index === current && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-primary" aria-hidden="true" />}
          </button>
        ))}
      </div>
      <div id="stage-panel" role="tabpanel" aria-labelledby={`stage-tab-${current}`} className="mt-8">
        <h3 className="sr-only">{localizedStageName(stage, locale)}</h3>
        {content}
      </div>
    </div>
  );
}

function EventPage({ event }: { event: EventDetailData }) {
  const { t, locale } = useI18n();
  const content = localizedEventDetail(event, locale);
  usePageMeta(`${content.title} - Le Cercle`, clip(content.summary), {
    image: event.cover_url,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Event",
      name: content.title,
      description: clip(content.summary),
      startDate: event.starts_at,
      endDate: event.ends_at ?? undefined,
      eventStatus: event.is_cancelled ? "https://schema.org/EventCancelled" : "https://schema.org/EventScheduled",
      image: event.cover_url ? [absoluteUrl(event.cover_url)] : undefined,
      url: `${SITE_URL}/events/${event.slug}`,
      // Sans lieu saisi, c'est une compétition en ligne : la page elle-même en est l'adresse.
      ...(event.location
        ? { location: { "@type": "Place", name: event.location, address: event.location } }
        : {
            eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
            location: { "@type": "VirtualLocation", url: `${SITE_URL}/events/${event.slug}` },
          }),
      organizer: { "@id": ORGANIZATION_ID },
    },
  });

  const hasBracket = event.stages.some((stage) => stage.matches.length > 0 || stage.standings.length > 0);
  const available: Record<SectionKey, boolean> = {
    about: content.body.length > 0,
    rules: content.rules.length > 0 || event.rules_url !== null || event.rules_file_url !== null,
    schedule: hasSchedule(event.stages),
    bracket: hasBracket || event.bracket_url !== null,
    results: event.results.length > 0,
    gallery: event.images.length > 0,
  };
  const label: Record<SectionKey, string> = {
    about: t.events.about,
    rules: t.events.rules,
    schedule: t.events.schedule,
    bracket: t.events.bracket,
    results: t.events.results,
    gallery: t.events.gallery,
  };
  // Compétition en cours ou à venir avec un planning : c'est l'onglet qu'on vient voir, il passe en premier. Sinon l'ordre de lecture habituel.
  const planningFirst = event.phase !== "past" && !event.is_cancelled && available.schedule;
  const order = planningFirst ? (["schedule", ...SECTION_ORDER.filter((key) => key !== "schedule")] as SectionKey[]) : SECTION_ORDER;
  const sections = order.filter((key) => available[key]).map((key) => ({ key, label: label[key] }));

  // Onglet ouvert : celui de l'adresse (`#schedule`), sinon le premier (le planning, pour une compétition en cours ou à venir).
  const { hash } = useLocation();
  const [picked, setPicked] = useState<SectionKey | null>(() => (isSectionKey(hash.slice(1)) ? (hash.slice(1) as SectionKey) : null));
  const fallback: SectionKey | undefined = sections[0]?.key;
  const current = sections.find((section) => section.key === picked)?.key ?? fallback;
  const select = (key: SectionKey) => {
    setPicked(key);
    window.history.replaceState(window.history.state, "", `#${key}`);
  };

  const bracketLink = event.bracket_url && (
    <a
      href={event.bracket_url}
      target="_blank"
      rel="noopener"
      aria-label={`${t.events.externalBracket} - ${t.external}`}
      className="group/link inline-flex shrink-0 items-center gap-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="border-b border-transparent group-hover/link:border-primary group-hover/link:text-primary">
        {t.events.externalBracket}
      </span>
      <ArrowUpRight className="size-4 group-hover/link:text-primary" />
    </a>
  );

  return (
    <article className="mt-8">
      <EventCover
        event={event}
        sizes={MEDIA_SIZES.wide}
        className={event.cover_url ? "aspect-[16/9] max-w-5xl" : "aspect-[21/6] sm:aspect-[21/5]"}
      />
      <header className="mt-8 max-w-3xl">
        <div className="flex flex-wrap items-center gap-3">
          <PhaseBadge event={event} />
          <TypeBadge type={event.type} />
          <RegistrationChip event={event} />
        </div>
        <h1 className="mt-4 font-display text-4xl leading-tight sm:text-6xl">{content.title}</h1>
        <img className="uline detail-uline ink" src="/img/underline.webp" alt="" />
        {content.summary && <p className="mt-6 text-lg leading-relaxed text-muted-foreground">{content.summary}</p>}
        {event.is_cancelled && (
          <p role="status" className="mt-6 border border-primary/60 bg-secondary p-3 text-sm">
            {t.events.cancelledNotice}
          </p>
        )}
      </header>

      <div className="mt-8">
        <InfoBar event={event} prize={content.prize} />
      </div>

      {current && (
        <div className="mt-12 min-w-0">
          <SectionTabs sections={sections} label={t.events.sectionsLabel} current={current} onSelect={select}>
            {current === "about" && (
              <div className="prose-cercle">
                <RichText source={content.body} />
              </div>
            )}
            {current === "rules" && <RulesBlock text={content.rules} url={event.rules_url} file={event.rules_file_url} />}
            {current === "schedule" && <Schedule event={event} onSeeStandings={available.bracket ? () => select("bracket") : undefined} />}
            {current === "bracket" && (
              <>
                {bracketLink && <div className="mb-6 flex justify-end">{bracketLink}</div>}
                <StageTabs
                  stages={event.stages.filter((stage) => stage.matches.length > 0 || stage.standings.length > 0)}
                  allStages={event.stages}
                  teams={event.teams}
                />
              </>
            )}
            {current === "results" && <ResultsBlock results={event.results} />}
            {current === "gallery" && <EventGallery images={event.images} />}
          </SectionTabs>
        </div>
      )}
    </article>
  );
}

function EventLoader({ slug }: { slug: string }) {
  const { t } = useI18n();
  const { data: event, error, loading, reload } = usePolled(() => getEvent(slug), REFRESH_MS);
  const notFound = error instanceof ApiError && error.status === 404;
  useNoIndex(notFound);
  return (
    <>
      {loading && (
        <div className="mt-8 animate-pulse" role="status" aria-label={t.loading}>
          <div className="aspect-[16/9] max-w-5xl bg-secondary" />
          <div className="mt-8 h-12 w-2/3 bg-secondary" />
        </div>
      )}
      {error && (
        <div role="alert" className="mt-8 border border-border p-8 text-center">
          <p>{notFound ? t.events.notFound : t.events.error}</p>
          {!notFound && (
            <Button variant="outline" className="mt-4" onClick={reload}>
              {t.events.retry}
            </Button>
          )}
        </div>
      )}
      {event && <EventPage event={event} />}
    </>
  );
}

export function EventDetail() {
  const { t } = useI18n();
  const { slug = "" } = useParams();
  usePageMeta(`${t.nav.events} - Le Cercle`);
  return (
    <main id="main-content" className="detail wrap">
      <nav className="crumb" aria-label={t.da.breadcrumb}>
        <Link to="/">{t.nav.home}</Link> / <Link to="/events">{t.nav.events}</Link>
      </nav>
      {/* `key` : changer d'événement repart d'un chargement propre. */}
      <EventLoader key={slug} slug={slug} />
    </main>
  );
}
