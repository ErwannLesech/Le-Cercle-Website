import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Play, X } from "lucide-react";
import { DISCORD_URL } from "@/components/layout/Controls";
import { EventNCard } from "@/components/events/EventCards";
import { PostCard } from "@/components/news/PostCard";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import type { Creator } from "@/data/creators";
import { localizedEvent, type EventSummary } from "@/data/events";
import { listPosts, localizedPost, type PostSummary } from "@/data/posts";
import { useAsync } from "@/hooks/useAsync";
import { useCarousel } from "@/hooks/useCarousel";
import { useHighlights } from "@/hooks/useEvents";
import { refreshMotion } from "@/lib/motion";

/*
  Panneau « À la une » (kit : « Panneau “À la une” (ticker + onglets Actualités / Events) »). Une barre avec un
  ticker qui fait défiler ce qui compte — un direct Twitch, les événements (en cours, puis les prochains) et les
  dernières actualités —, et un bouton « Tout voir » qui déroule le détail en onglets.

  Même contenu que l'ancien encart du Hero (carrousel), mêmes données (useHighlights, listPosts, créateurs en direct) ;
  seule la présentation change. Le lecteur Twitch n'est chargé qu'au clic (aucun cookie tiers avant).
*/

const TICKER_MS = 4800;
/** Événements à venir dans le panneau (les suivants sont sur la page Events). */
const UPCOMING_ITEMS = 3;
const NEWS_ITEMS = 3;

type Tab = "live" | "news" | "events";
type TickerItem = { key: string; kind: string; title: string; to: string };

export function Spotlight({ liveCreators }: { liveCreators: Creator[] }) {
  const { t, locale } = useI18n();
  const copy = HOME_COPY.spotlight2;
  const { ongoing, upcoming, recent, ready } = useHighlights();
  const { data: news, loading: newsLoading } = useAsync(() => listPosts({ limit: NEWS_ITEMS }), []);
  const bodyId = useId();

  const events = [...ongoing, ...upcoming.slice(0, UPCOMING_ITEMS)];
  // Rien d'en cours ni à venir : le dernier événement terminé, plutôt qu'un vide.
  if (events.length === 0 && recent[0]) events.push(recent[0]);
  const posts = news?.items ?? [];

  const items: TickerItem[] = [
    ...liveCreators.map((creator) => ({
      key: `l-${creator.id}`,
      kind: pick(copy.live, locale),
      title: creator.handle,
      to: "/createurs",
    })),
    ...events.map((event: EventSummary) => ({
      key: `e-${event.id}`,
      kind: pick(copy.event, locale),
      title: localizedEvent(event, locale).title,
      to: `/events/${event.slug}`,
    })),
    ...posts.map((post: PostSummary) => ({
      key: `n-${post.id}`,
      kind: pick(copy.news, locale),
      title: localizedPost(post, locale).title,
      to: `/actualites/${post.slug}`,
    })),
  ];
  const carousel = useCarousel(items.length, TICKER_MS);
  const current = items[carousel.index];

  const tabs: Tab[] = [...(liveCreators.length > 0 ? (["live"] as const) : []), "news", "events"];
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Tab | null>(null);
  const tab = chosen && tabs.includes(chosen) ? chosen : tabs[0];
  const tabLabel: Record<Tab, string> = { live: pick(copy.live, locale), news: t.nav.news, events: t.nav.events };
  const loading = !ready || newsLoading;
  // Déplier ou replier le panneau change la hauteur de la page : les déclencheurs de scroll sont recalculés.
  useEffect(() => {
    const frame = requestAnimationFrame(refreshMotion);
    return () => cancelAnimationFrame(frame);
  }, [open, tab]);

  return (
    <section className="alaune" id="alaune" aria-label={pick(copy.tickerLabel, locale)}>
      <div className="wrap">
        <div className="al-bar" {...carousel.engagement}>
          <span className="al-tag">
            <i aria-hidden="true" />
            <span>{pick(HOME_COPY.spotlight.label, locale)}</span>
          </span>
          <div className="al-ticker" aria-live={carousel.autoplaying ? "off" : "polite"}>
            {current ? (
              <Link key={current.key} to={current.to}>
                <small>{current.kind}</small>
                {current.title}
              </Link>
            ) : (
              <span className="al-idle">{loading ? t.loading : t.events.heroNone}</span>
            )}
          </div>
          <button
            type="button"
            className="al-toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((value) => !value)}
          >
            <span>{open ? t.da.close : pick(copy.all, locale)}</span>
            <ChevronDown className="chev size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="al-body" id={bodyId} hidden={!open}>
          <div className="al-tabs" role="tablist" aria-label={pick(copy.tickerLabel, locale)}>
            {tabs.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`${bodyId}-tab-${key}`}
                aria-selected={tab === key}
                aria-controls={`${bodyId}-pane-${key}`}
                onClick={() => setChosen(key)}
              >
                {tabLabel[key]}
              </button>
            ))}
          </div>

          {tab === "live" && (
            <div className="al-pane" role="tabpanel" id={`${bodyId}-pane-live`} aria-labelledby={`${bodyId}-tab-live`}>
              <div className="ngrid">
                {liveCreators.map((creator) => (
                  <LiveCard key={creator.id} creator={creator} />
                ))}
              </div>
              <div className="al-more">
                <Link to="/createurs">{t.nav.creators} →</Link>
              </div>
            </div>
          )}

          {tab === "news" && (
            <div className="al-pane" role="tabpanel" id={`${bodyId}-pane-news`} aria-labelledby={`${bodyId}-tab-news`}>
              {posts.length > 0 ? (
                <div className="ngrid">
                  {posts.map((post, index) => (
                    <PostCard key={post.id} post={post} index={index} />
                  ))}
                </div>
              ) : (
                <p className="notice">{t.news.empty}</p>
              )}
              <div className="al-more">
                <Link to="/actualites">{pick(copy.allNews, locale)}</Link>
              </div>
            </div>
          )}

          {tab === "events" && (
            <div className="al-pane" role="tabpanel" id={`${bodyId}-pane-events`} aria-labelledby={`${bodyId}-tab-events`}>
              {events.length > 0 ? (
                <div className="ngrid">
                  {events.map((event, index) => (
                    <EventNCard key={event.id} event={event} index={index} />
                  ))}
                </div>
              ) : (
                <div className="al-ev">
                  <div className="al-evempty">
                    <img className="ink" src="/img/fw1.webp" alt="" loading="lazy" />
                    <span className="eyebrow">{pick(copy.comingSoon, locale)}</span>
                    <b>{t.events.heroNone}</b>
                    <a className="btn btn-ink" href={DISCORD_URL} target="_blank" rel="noreferrer">
                      {pick(copy.discordAlert, locale)}
                    </a>
                  </div>
                </div>
              )}
              <div className="al-more">
                <Link to="/events">{pick(copy.allEvents, locale)}</Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/**
 * Direct d'un créateur : l'image du live (servie en clair par Twitch, sans cookie) au format d'une carte, puis le
 * lecteur au clic seulement. Twitch exige le nom de domaine du site (`parent`) pour accepter l'intégration.
 */
function LiveCard({ creator }: { creator: Creator }) {
  const { locale, t } = useI18n();
  const copy = HOME_COPY.spotlight;
  const [playing, setPlaying] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const login = creator.twitch_login;
  const preview = `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login.toLowerCase()}-640x360.jpg`;
  const player = `https://player.twitch.tv/?channel=${encodeURIComponent(login)}&parent=${encodeURIComponent(window.location.hostname)}&autoplay=true`;
  return (
    <div className="ncard live-card">
      <div className="thumb">
        {playing ? (
          <iframe src={player} title={`${creator.handle} — Twitch`} allow="autoplay; fullscreen" allowFullScreen />
        ) : (
          <button
            type="button"
            className="live-play"
            onClick={() => setPlaying(true)}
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
      <div className="body">
        <span className="cat">
          <i aria-hidden="true" />
          {t.live}
        </span>
        <h3>{creator.handle}</h3>
        {creator.game && <p>{creator.game}</p>}
        {playing && (
          <button type="button" className="live-close" onClick={() => setPlaying(false)}>
            <X className="size-4" aria-hidden="true" />
            {pick(copy.closeLive, locale)}
          </button>
        )}
      </div>
    </div>
  );
}
