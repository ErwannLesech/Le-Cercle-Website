import { useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import { Enso } from "@/components/ink/Ink";
import { CreatorAvatar, LiveBadge } from "@/components/creators/CreatorCards";
import { Countdown, EventCover, EventWhen, PhaseBadge } from "@/components/events/EventBits";
import { PostCover, PostMeta } from "@/components/news/PostCard";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import type { Creator } from "@/data/creators";
import { localizedEvent, type EventSummary } from "@/data/events";
import { listPosts, localizedPost, type PostSummary } from "@/data/posts";
import { useAsync } from "@/hooks/useAsync";
import { useCarousel } from "@/hooks/useCarousel";
import { useHighlights, useNow } from "@/hooks/useEvents";
import { cn } from "@/lib/utils";

/*
  Encart phare du Hero : un carrousel unique qui mêle les événements (en cours, puis les
  prochains) et les dernières actualités, pour donner envie d'ouvrir les deux pages.
  Défilement automatique sobre (cf. useCarousel : il s'arrête au survol, au clavier, sur
  pause et avec prefers-reduced-motion). Un direct Twitch passe en première diapositive (LiveSlide).
*/

const AUTOPLAY_MS = 8000;
/** Événements à venir dans le carrousel (les suivants sont sur la page Events). */
const UPCOMING_SLIDES = 3;
const NEWS_SLIDES = 2;

type Slide = { kind: "live"; creator: Creator } | { kind: "event"; event: EventSummary } | { kind: "news"; post: PostSummary };

const slideKey = (slide: Slide) =>
  slide.kind === "live" ? `l-${slide.creator.id}` : slide.kind === "event" ? `e-${slide.event.id}` : `n-${slide.post.id}`;

/** Le lien texte qui clôt chaque diapositive. */
function SlideLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-2 text-sm font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
      <ArrowUpRight className="size-4" />
    </Link>
  );
}

function EventSlide({ event }: { event: EventSummary }) {
  const { t, locale } = useI18n();
  const now = useNow();
  const { title } = localizedEvent(event, locale);
  const to = `/events/${event.slug}`;
  return (
    <div>
      <Link to={to} tabIndex={-1} aria-hidden="true" className="group block">
        <EventCover event={event} className="aspect-[16/10]" />
      </Link>
      <div className="space-y-4 p-5 sm:p-7">
        <PhaseBadge event={event} />
        <h2 className="line-clamp-2 font-display text-3xl leading-tight sm:text-4xl">
          <Link to={to} className="hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {title}
          </Link>
        </h2>
        <EventWhen event={event} className="block text-sm text-muted-foreground" />
        {event.phase === "upcoming" && !event.is_cancelled && <Countdown startsAt={event.starts_at} now={now} className="pt-1" />}
        <div className="pt-2">
          <SlideLink to={to}>{t.events.seeEvent}</SlideLink>
        </div>
      </div>
    </div>
  );
}

function NewsSlide({ post, index }: { post: PostSummary; index: number }) {
  const { locale } = useI18n();
  const { title, excerpt } = localizedPost(post, locale);
  const to = `/actualites/${post.slug}`;
  return (
    <div>
      <Link to={to} tabIndex={-1} aria-hidden="true" className="group block">
        <PostCover post={post} index={index} className="aspect-[16/10]" />
      </Link>
      <div className="p-5 sm:p-7">
        <span className="text-[10px] font-semibold uppercase tracking-[.18em] text-primary">
          {pick(HOME_COPY.latestNews, locale)}
        </span>
        <h2 className="mt-3 line-clamp-2 font-display text-3xl leading-tight sm:text-4xl">
          <Link to={to} className="hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {title}
          </Link>
        </h2>
        {excerpt && <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{excerpt}</p>}
        <div className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="w-44">
            <PostMeta post={post} />
          </div>
          <SlideLink to={to}>{pick(HOME_COPY.spotlight.seeNews, locale)}</SlideLink>
        </div>
      </div>
    </div>
  );
}

const iconButton =
  "grid size-8 place-items-center rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function HeroSpotlight({ liveCreators }: { liveCreators: Creator[] }) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  const { ongoing, upcoming, recent, ready } = useHighlights();
  const { data: news, loading: newsLoading } = useAsync(() => listPosts({ limit: NEWS_SLIDES }), []);

  const eventSlides = [...ongoing, ...upcoming.slice(0, UPCOMING_SLIDES)];
  // Rien d'en cours ni à venir : le dernier événement terminé, plutôt qu'un vide.
  if (eventSlides.length === 0 && recent[0]) eventSlides.push(recent[0]);
  const slides: Slide[] = [
    ...liveCreators.map((creator): Slide => ({ kind: "live", creator })),
    ...eventSlides.map((event): Slide => ({ kind: "event", event })),
    ...(news?.items ?? []).map((post): Slide => ({ kind: "news", post })),
  ];
  const [livePlaying, setLivePlaying] = useState(false);
  // Le défilement s'arrête tant qu'un lecteur est ouvert : il serait coupé en pleine lecture.
  const carousel = useCarousel(slides.length, livePlaying ? null : AUTOPLAY_MS);

  if (!ready || newsLoading)
    return <div className="h-[32rem] animate-pulse border border-border bg-surface" role="status" aria-label={t.loading} />;

  const current = slides[carousel.index];
  const playing = livePlaying && current?.kind === "live";
  const many = slides.length > 1;

  return (
    <div>
      <div
        {...carousel.engagement}
        aria-roledescription="carousel"
        aria-label={t.events.carousel.label}
        className="border border-primary/60 bg-surface"
      >
        {current ? (
          <div aria-live={carousel.autoplaying ? "off" : "polite"} className="min-h-[28rem]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={slideKey(current)}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0 }}
                transition={{ duration: reduce ? 0 : 0.24 }}
              >
                {current.kind === "live" ? (
                  <LiveSlide creator={current.creator} playing={playing} onPlayingChange={setLivePlaying} />
                ) : current.kind === "event" ? (
                  <EventSlide event={current.event} />
                ) : (
                  <NewsSlide post={current.post} index={carousel.index} />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        ) : (
          <div className="p-8">
            <h2 className="font-display text-3xl leading-tight">{t.events.heroNone}</h2>
            <div className="mt-6">
              <SlideLink to="/events">{t.events.heroAll}</SlideLink>
            </div>
          </div>
        )}

        {many && (
          <div className="flex items-center justify-between gap-3 border-t border-border px-3 py-2">
            <div className="flex items-center gap-2" role="tablist" aria-label={t.events.carousel.label}>
              {slides.map((slide, index) => (
                <button
                  key={slideKey(slide)}
                  type="button"
                  role="tab"
                  aria-selected={index === carousel.index}
                  aria-label={`${index + 1}/${slides.length}`}
                  onClick={() => carousel.go(index)}
                  className="group grid h-8 place-items-center px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className={cn(
                      "block h-1 w-6 transition-colors",
                      index === carousel.index ? "bg-primary" : "bg-border group-hover:bg-muted-foreground",
                    )}
                  />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button type="button" onClick={carousel.prev} aria-label={t.events.carousel.prev} className={iconButton}>
                <ChevronLeft className="size-4" />
              </button>
              <button type="button" onClick={carousel.next} aria-label={t.events.carousel.next} className={iconButton}>
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        )}
      </div>

    </div>
  );
}

/**
 * Direct d'un créateur, en diapositive du carrousel : l'image du live (servie en clair par
 * Twitch, sans cookie) au même format que les autres, puis le lecteur au clic seulement.
 * Twitch exige le nom de domaine du site (`parent`) pour accepter l'intégration.
 */
function LiveSlide({
  creator,
  playing,
  onPlayingChange,
}: {
  creator: Creator;
  playing: boolean;
  onPlayingChange: (playing: boolean) => void;
}) {
  const { locale } = useI18n();
  const copy = HOME_COPY.spotlight;
  const [previewFailed, setPreviewFailed] = useState<string | null>(null);
  const preview = `https://static-cdn.jtvnw.net/previews-ttv/live_user_${creator.twitch_login.toLowerCase()}-640x360.jpg`;
  const player = `https://player.twitch.tv/?channel=${encodeURIComponent(creator.twitch_login)}&parent=${encodeURIComponent(window.location.hostname)}&autoplay=true`;
  return (
    <div>
      {playing ? (
        <div className="relative aspect-[16/10] overflow-hidden border-b border-border bg-black">
          <iframe
            src={player}
            title={`${creator.handle} — Twitch`}
            allow="autoplay; fullscreen"
            allowFullScreen
            className="absolute inset-0 size-full"
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onPlayingChange(true)}
          aria-label={`${pick(copy.live, locale)} — ${creator.handle}`}
          className="group relative block aspect-[16/10] w-full overflow-hidden border-b border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {previewFailed !== preview ? (
            <img
              src={preview}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setPreviewFailed(preview)}
              className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            <span className="news-visual relative block size-full">
              <Enso className="absolute left-1/2 top-1/2 size-1/4 -translate-x-1/2 -translate-y-1/2 text-primary/15" />
            </span>
          )}
          <span aria-hidden="true" className="absolute inset-0 grid place-items-center bg-black/20 transition-colors group-hover:bg-black/5">
            <span className="grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg">
              <Play className="ml-0.5 size-6 fill-current" />
            </span>
          </span>
        </button>
      )}
      <div className="p-5 sm:p-7">
        <LiveBadge />
        <div className="mt-2 flex items-center justify-between gap-4">
          <span className="flex min-w-0 items-center gap-3">
            <CreatorAvatar creator={{ ...creator, is_live: false }} className="size-10 text-xs" />
            <span className="truncate font-display text-3xl leading-tight sm:text-4xl">{creator.handle}</span>
          </span>
          {playing ? (
            <button
              type="button"
              onClick={() => onPlayingChange(false)}
              className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" />
              {pick(copy.closeLive, locale)}
            </button>
          ) : (
            <span className="shrink-0 text-sm font-semibold text-primary">{pick(copy.live, locale)}</span>
          )}
        </div>
      </div>
    </div>
  );
}
