import { Link } from "react-router-dom";
import { FaDiscord } from "react-icons/fa6";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InkWash, SnakeRing } from "@/components/ink/Ink";
import { useI18n } from "@/contexts/AppProviders";
import { CreatorAvatar, LiveBadge } from "@/components/creators/CreatorCards";
import { twitchUrl, type Creator } from "@/data/creators";
import { useCreators } from "@/hooks/useCreators";
import { HeroEvents } from "@/components/events/HeroEvents";
import { LatestNews } from "./LatestNews";

export function Hero() {
  const { t } = useI18n();
  const { creators } = useCreators();
  // L'API place les créateurs en direct en tête : le premier est celui mis en avant.
  const liveCreators = (creators ?? []).filter((creator) => creator.is_live);
  const live = liveCreators[0];
  const others = liveCreators.length - 1;
  return (
    <section className="hero-section relative overflow-hidden border-b border-border">
      <InkWash />
      <div className="site-container hero-grid relative grid items-center gap-12 py-16 lg:grid-cols-[1.25fr_.75fr] lg:py-20">
        <div className="relative z-10">
          <SnakeRing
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
          <HeroEvents />
          {live && <LiveStrip creator={live} others={others} />}
        </div>
      </div>
      <LatestNews />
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
