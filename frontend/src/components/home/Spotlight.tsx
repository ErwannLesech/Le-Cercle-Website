import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { Countdown, EventMeta, EventWhen, PhaseBadge } from "@/components/events/EventBits";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import type { Creator } from "@/data/creators";
import { localizedEvent, type EventSummary } from "@/data/events";
import { listPosts, localizedPost, type PostSummary } from "@/data/posts";
import { useAsync } from "@/hooks/useAsync";
import { useCarousel } from "@/hooks/useCarousel";
import { useHighlights, useNow } from "@/hooks/useEvents";
import { formatDate } from "@/lib/format";
import { inkThumb } from "@/lib/inkThumb";
import { cn } from "@/lib/utils";

/*
  Carrousel « À la une », juste sous le hero (le bouton « Défiler » du hero y descend). Une diapositive à la fois, qui
  mêle ce qui se passe au Cercle : un direct Twitch en première position, puis les événements (en cours, puis les
  prochains) et les dernières actualités — mêmes sources qu'avant la refonte (useHighlights, listPosts, créateurs en
  direct). Défilement automatique sobre (cf. useCarousel : il s'arrête au survol, au clavier, sur pause, pendant un
  lecteur ouvert et avec prefers-reduced-motion). Le lecteur Twitch n'est chargé qu'au clic (aucun cookie tiers avant).
*/

const AUTOPLAY_MS = 8000;
/** Événements à venir dans le carrousel (les suivants sont sur la page Events). */
const UPCOMING_SLIDES = 3;
const NEWS_SLIDES = 2;

type Slide = { kind: "live"; creator: Creator } | { kind: "event"; event: EventSummary } | { kind: "news"; post: PostSummary };

const slideKey = (slide: Slide) =>
  slide.kind === "live" ? `l-${slide.creator.id}` : slide.kind === "event" ? `e-${slide.event.id}` : `n-${slide.post.id}`;

/** Visuel d'une diapositive : l'image si elle existe et charge, sinon une vignette d'encre du kit. */
function Media({ src, fallback, children }: { src: string | null; fallback: number; children?: ReactNode }) {
  const [failed, setFailed] = useState<string | null>(null);
  const showImage = src && failed !== src;
  return (
    <div className="feat-media">
      {showImage ? (
        <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
      ) : (
        <img className="ink" src={inkThumb(fallback)} alt="" />
      )}
      {children}
    </div>
  );
}

function EventSlide({ event, index }: { event: EventSummary; index: number }) {
  const { t, locale } = useI18n();
  const now = useNow();
  const { title, summary } = localizedEvent(event, locale);
  const to = `/events/${event.slug}`;
  return (
    <>
      <Link to={to} className="feat-link" tabIndex={-1} aria-hidden="true">
        <Media src={event.cover_url} fallback={index + 3} />
      </Link>
      <div className="feat-body">
        <PhaseBadge event={event} className="self-start" />
        <h3 className={cn(event.is_cancelled && "line-through")}>
          <Link to={to}>{title}</Link>
        </h3>
        <EventMeta event={event} />
        <EventWhen event={event} className="when" />
        {summary && <p>{summary}</p>}
        {event.phase === "upcoming" && !event.is_cancelled && <Countdown startsAt={event.starts_at} now={now} />}
        <Link to={to} className="feat-cta">
          {t.events.seeEvent}
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}

function NewsSlide({ post, index }: { post: PostSummary; index: number }) {
  const { t, locale } = useI18n();
  const { title, excerpt } = localizedPost(post, locale);
  const to = `/actualites/${post.slug}`;
  const category = post.category ?? (post.format === "video" ? t.news.video : t.news.article);
  return (
    <>
      <Link to={to} className="feat-link" tabIndex={-1} aria-hidden="true">
        <Media src={post.cover_url ?? post.video_thumbnail_url} fallback={index}>
          {post.format === "video" && (
            <span className="play">
              <Play className="size-4 fill-current" aria-hidden="true" />
              {t.news.video}
            </span>
          )}
        </Media>
      </Link>
      <div className="feat-body">
        <span className="cat">
          <i aria-hidden="true" />
          {category}
          {post.published_at && (
            <>
              {" · "}
              <time dateTime={post.published_at}>{formatDate(post.published_at)}</time>
            </>
          )}
        </span>
        <h3>
          <Link to={to}>{title}</Link>
        </h3>
        {excerpt && <p>{excerpt}</p>}
        {post.author && (
          <small className="by">
            {t.news.by} <b>{post.author}</b>
          </small>
        )}
        <Link to={to} className="feat-cta">
          {pick(HOME_COPY.spotlight.seeNews, locale)}
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}

/**
 * Direct d'un créateur : l'image du live (servie en clair par Twitch, sans cookie), puis le lecteur au clic seulement.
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
  const { t, locale } = useI18n();
  const copy = HOME_COPY.spotlight;
  const [previewFailed, setPreviewFailed] = useState(false);
  const login = creator.twitch_login;
  const preview = `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login.toLowerCase()}-640x360.jpg`;
  const player = `https://player.twitch.tv/?channel=${encodeURIComponent(login)}&parent=${encodeURIComponent(window.location.hostname)}&autoplay=true`;
  return (
    <>
      <div className="feat-media">
        {playing ? (
          <iframe src={player} title={`${creator.handle} — Twitch`} allow="autoplay; fullscreen" allowFullScreen />
        ) : (
          <button
            type="button"
            className="live-play"
            onClick={() => onPlayingChange(true)}
            aria-label={`${pick(copy.live, locale)} — ${creator.handle}`}
          >
            {previewFailed ? (
              <img className="ink" src="/img/t1.webp" alt="" />
            ) : (
              <img src={preview} alt="" referrerPolicy="no-referrer" onError={() => setPreviewFailed(true)} />
            )}
            <span className="play-disc" aria-hidden="true">
              <Play className="size-6 fill-current" />
            </span>
          </button>
        )}
      </div>
      <div className="feat-body">
        <span className="cat">
          <i aria-hidden="true" />
          {t.live}
        </span>
        <h3>{creator.handle}</h3>
        {creator.game && <p>{creator.game}</p>}
        {playing ? (
          <button type="button" className="live-close" onClick={() => onPlayingChange(false)}>
            <X className="size-4" aria-hidden="true" />
            {pick(copy.closeLive, locale)}
          </button>
        ) : (
          <button type="button" className="feat-cta" onClick={() => onPlayingChange(true)}>
            {pick(copy.live, locale)}
            <Play className="size-4 fill-current" aria-hidden="true" />
          </button>
        )}
      </div>
    </>
  );
}

export function Spotlight({ liveCreators }: { liveCreators: Creator[] }) {
  const { t, locale } = useI18n();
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
  const label = t.events.carousel.label;
  const current = slides[carousel.index];
  const many = slides.length > 1;
  const loading = !ready || newsLoading;

  return (
    <section className="featured" id="alaune" aria-labelledby="alaune-title">
      <div className="wrap">
        <div className="feat-head">
          <h2 id="alaune-title">{pick(HOME_COPY.spotlight.label, locale)}</h2>
          <div className="feat-links">
            <Link to="/actualites">{t.nav.news}</Link>
            <Link to="/events">{t.nav.events}</Link>
          </div>
        </div>

        {loading ? (
          <div className="feat feat-empty skeleton-block" role="status" aria-label={t.loading} />
        ) : (
          <div {...carousel.engagement} className="feat" role="group" aria-roledescription="carousel" aria-label={label}>
            {current ? (
              <div
                key={slideKey(current)}
                className="feat-slide"
                role="group"
                aria-roledescription="slide"
                aria-label={t.events.carousel.position.replace("%s", String(carousel.index + 1)).replace("%s", String(slides.length))}
                aria-live={carousel.autoplaying ? "off" : "polite"}
              >
                {current.kind === "live" ? (
                  <LiveSlide creator={current.creator} playing={livePlaying} onPlayingChange={setLivePlaying} />
                ) : current.kind === "event" ? (
                  <EventSlide event={current.event} index={carousel.index} />
                ) : (
                  <NewsSlide post={current.post} index={carousel.index} />
                )}
              </div>
            ) : (
              <div className="feat-empty">
                <h3>{t.events.heroNone}</h3>
                <Link to="/events" className="feat-cta">
                  {t.events.heroAll}
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </Link>
              </div>
            )}

            {many && (
              <div className="feat-foot">
                <div className="feat-dots" role="tablist" aria-label={label}>
                  {slides.map((slide, index) => (
                    <button
                      key={slideKey(slide)}
                      type="button"
                      role="tab"
                      aria-selected={index === carousel.index}
                      aria-label={`${index + 1}/${slides.length}`}
                      onClick={() => carousel.go(index)}
                    >
                      <span />
                    </button>
                  ))}
                </div>
                <div className="feat-nav">
                  <button
                    type="button"
                    onClick={carousel.togglePause}
                    aria-label={carousel.paused ? t.events.carousel.play : t.events.carousel.pause}
                  >
                    {carousel.paused ? <Play className="size-4" aria-hidden="true" /> : <Pause className="size-4" aria-hidden="true" />}
                  </button>
                  <button type="button" onClick={carousel.prev} aria-label={t.events.carousel.prev}>
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </button>
                  <button type="button" onClick={carousel.next} aria-label={t.events.carousel.next}>
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
