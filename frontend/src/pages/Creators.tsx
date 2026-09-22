import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { Reveal } from "@/components/home/HomeShared";
import { BrushUnderline, Hanko } from "@/components/ink/Ink";
import { CreatorCard, LiveBadge, LiveCard } from "@/components/creators/CreatorCards";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { useCreators } from "@/hooks/useCreators";
import { usePageMeta } from "@/hooks/usePageMeta";
import { cn } from "@/lib/utils";

export function Creators() {
  const { t } = useI18n();
  usePageMeta(`${t.nav.creators} — Le Cercle`, t.creators.intro);
  const { creators, error, loading, reload } = useCreators();
  // L'API renvoie déjà les créateurs en direct en tête : le roster garde cet ordre.
  const live = (creators ?? []).filter((creator) => creator.is_live);

  return (
    <main id="main-content" className="site-container py-16 sm:py-20">
      <header>
        <span className="text-xs font-semibold uppercase tracking-[.18em] text-primary">Le Cercle</span>
        <h1 className="mt-4 font-display text-5xl sm:text-7xl">{t.nav.creators}</h1>
        <BrushUnderline className="mt-3 h-2 w-28 text-primary" />
        <p className="mt-6 max-w-xl text-muted-foreground">{t.creators.intro}</p>
      </header>

      {/* Toujours présent (même vide) pour que l'apparition d'un live soit annoncée aux lecteurs d'écran. */}
      <div aria-live="polite">
        {live.length > 0 && (
          <section aria-labelledby="live-now-title" className="mt-12 sm:mt-16">
            <div className="mb-4 flex items-center gap-3">
              <LiveBadge />
              <h2 id="live-now-title" className="sr-only">
                {t.creators.liveNow}
              </h2>
              <span className="h-px flex-1 bg-primary/40" />
              <span className="text-xs tabular-nums text-muted-foreground">
                {t.creators.liveCount.replace("%s", String(live.length))}
              </span>
            </div>
            <div className={cn("grid gap-4", live.length > 1 && "lg:grid-cols-2")}>
              {live.map((creator) => (
                <LiveCard key={creator.id} creator={creator} />
              ))}
            </div>
          </section>
        )}
      </div>

      <div className="mt-14 sm:mt-20" aria-busy={loading}>
        {loading && (
          <div className="grid animate-pulse gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label={t.loading}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-64 border border-border bg-secondary" />
            ))}
          </div>
        )}

        {error && (
          <div role="alert" className="border border-border p-8 text-center">
            <p>{t.creators.error}</p>
            <Button variant="outline" className="mt-4" onClick={reload}>
              {t.creators.retry}
            </Button>
          </div>
        )}

        {creators && creators.length === 0 && (
          <p className="border border-border p-10 text-center text-muted-foreground">{t.creators.empty}</p>
        )}

        {creators && creators.length > 0 && (
          <Reveal>
            <section aria-labelledby="roster-title">
              <div className="mb-8 flex items-center gap-4">
                <h2 id="roster-title" className="font-display text-3xl sm:text-4xl">
                  {t.creators.rosterTitle}
                </h2>
                <span className="h-px flex-1 bg-border" />
                <span className="text-xs tabular-nums text-muted-foreground">{creators.length}</span>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {creators.map((creator) => (
                  <CreatorCard key={creator.id} creator={creator} />
                ))}
              </div>
            </section>
          </Reveal>
        )}
      </div>

      <div className="mt-20 grid gap-6 border border-border bg-surface p-6 sm:p-8 md:grid-cols-[auto_1fr_auto] md:items-center">
        <Hanko />
        <div>
          <h2 className="font-display text-3xl">{t.creators.joinTitle}</h2>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">{t.creators.joinCopy}</p>
        </div>
        <Button asChild size="lg">
          <Link to="/recrutement">
            {t.creators.joinCta}
            <ArrowUpRight />
          </Link>
        </Button>
      </div>
    </main>
  );
}
