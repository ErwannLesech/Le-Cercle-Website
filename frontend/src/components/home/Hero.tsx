import { Link } from "react-router-dom";
import { FaDiscord } from "react-icons/fa6";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Enso, InkWash } from "@/components/ink/Ink";
import { useI18n } from "@/contexts/AppProviders";
import { CreatorAvatar, LiveBadge } from "@/components/creators/CreatorCards";
import { twitchUrl, type Creator } from "@/data/creators";
import { useCreators } from "@/hooks/useCreators";
import { useMockData } from "@/hooks/useMockData";
import { getEvents } from "@/data/api";

export function Hero() {
  const { locale, t } = useI18n();
  const events = useMockData(getEvents, []);
  const { creators } = useCreators();
  const event = events[0];
  // L'API place les créateurs en direct en tête : le premier est celui mis en avant.
  const liveCreators = (creators ?? []).filter((creator) => creator.is_live);
  const live = liveCreators[0];
  const others = liveCreators.length - 1;
  return (
    <section className="hero-section relative overflow-hidden border-b border-border">
      <InkWash />
      <div className="site-container hero-grid relative grid items-center gap-12 py-16 lg:grid-cols-[1.25fr_.75fr] lg:py-20">
        <div className="relative z-10">
          <Enso
            hero
            className="absolute -left-16 top-1/2 -z-10 size-[min(72vw,570px)] -translate-y-1/2 text-foreground opacity-10"
          />
          <p className="mb-5 text-xs font-semibold uppercase tracking-[.2em] text-primary">{t.heroOverline}</p>
          <h1 className="font-display text-[clamp(3rem,8vw,7rem)] leading-[.86] tracking-[.01em]">{t.heroTitle}</h1>
          <p className="mt-7 max-w-xl text-lg leading-relaxed text-muted-foreground sm:text-xl">{t.heroTagline}</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <a href="https://discord.gg/placeholder" target="_blank" rel="noreferrer">
                <FaDiscord />
                {t.joinDiscord}
              </a>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link to="/classement">
                {t.seeLadder}
                <ArrowUpRight />
              </Link>
            </Button>
          </div>
        </div>
        <div className="relative z-10 justify-self-stretch lg:max-w-md">
          <div className="border border-border bg-surface p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">{t.nextEvent}</span>
              <span className="rounded-sm border border-border px-2 py-1 text-[10px]">{event?.game ?? "League of Legends"}</span>
            </div>
            <h2 className="mt-8 font-display text-3xl leading-tight">{event?.title[locale] ?? "Le Cercle Open"}</h2>
            <p className="mt-3 tabular-nums text-sm text-muted-foreground">24.09.2026 · 19:00 CEST</p>
            <div className="mt-6 grid grid-cols-3 border-y border-border py-4 text-center tabular-nums">
              <div>
                <b className="font-display text-3xl">05</b>
                <small className="block text-muted-foreground">{t.days}</small>
              </div>
              <div className="border-x border-border">
                <b className="font-display text-3xl">12</b>
                <small className="block text-muted-foreground">{t.hours}</small>
              </div>
              <div>
                <b className="font-display text-3xl">34</b>
                <small className="block text-muted-foreground">{t.minutes}</small>
              </div>
            </div>
            <Link to="/events" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold hover:text-primary">
              {t.seeEvent}
              <ArrowUpRight className="size-4" />
            </Link>
          </div>
          {live && <LiveStrip creator={live} others={others} />}
        </div>
      </div>
    </section>
  );
}

/** Créateur en direct sous la carte de l'événement ; s'il y en a plusieurs, le lien mène à la page qui les présente tous. */
function LiveStrip({ creator, others }: { creator: Creator; others: number }) {
  const { t } = useI18n();
  const className =
    "mt-3 flex items-center gap-3 border border-border bg-background p-3 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const content = (
    <>
      <CreatorAvatar creator={{ ...creator, is_live: false }} className="size-9 text-xs" />
      <span className="min-w-0 truncate text-sm font-semibold">
        {creator.handle}
        {others > 0 && <span className="ml-1.5 font-normal text-muted-foreground">+{others}</span>}
      </span>
      <LiveBadge className="ml-auto" />
    </>
  );
  return others > 0 ? (
    <Link to="/createurs" className={className}>
      {content}
    </Link>
  ) : (
    <a
      href={twitchUrl(creator.twitch_login)}
      target="_blank"
      rel="noopener"
      aria-label={`${creator.handle} — ${t.liveCreator} — ${t.external}`}
      className={className}
    >
      {content}
    </a>
  );
}
