import { useRef } from "react";
import { Link } from "react-router-dom";
import { PageHero } from "@/components/da/PageHero";
import { SectionHead } from "@/components/da/SectionHead";
import { CreatorsScene } from "@/components/da/scenes";
import { CreatorCard, LiveBadge, LiveCard } from "@/components/creators/CreatorCards";
import { useI18n } from "@/contexts/AppProviders";
import { useCreators } from "@/hooks/useCreators";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";

export function Creators() {
  const { t } = useI18n();
  usePageMeta(`${t.nav.creators} — Le Cercle`, t.creators.intro);
  const { creators, error, loading, reload } = useCreators();
  const root = useRef<HTMLElement>(null);
  usePageMotion(root, [creators?.length]);
  // L'API renvoie déjà les créateurs en direct en tête : le roster garde cet ordre.
  const live = (creators ?? []).filter((creator) => creator.is_live);

  return (
    <main id="main-content" ref={root}>
      <PageHero
        scene={<CreatorsScene />}
        breadcrumb={t.nav.creators}
        eyebrow={t.da.heroes.creators.eyebrow}
        title={t.nav.creators}
        lede={t.da.heroes.creators.lede}
      />

      <section className="psec wrap" aria-busy={loading}>
        {/* Toujours présent (même vide) pour que l'apparition d'un live soit annoncée aux lecteurs d'écran. */}
        <div aria-live="polite">
          {live.length > 0 && (
            <section aria-labelledby="live-now-title" className="live-now">
              <div className="live-now-head">
                <LiveBadge />
                <h2 id="live-now-title" className="sr-only">
                  {t.creators.liveNow}
                </h2>
                <span className="live-now-count">{t.creators.liveCount.replace("%s", String(live.length))}</span>
              </div>
              <div className="live-now-grid">
                {live.map((creator) => (
                  <LiveCard key={creator.id} creator={creator} />
                ))}
              </div>
            </section>
          )}
        </div>

        {loading && (
          <div className="cgrid" role="status" aria-label={t.loading}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="ccard skeleton" aria-hidden="true">
                <div className="ph" />
                <div className="t">
                  <span className="sk-line w-1/2" />
                </div>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div role="alert" className="notice">
            <p>{t.creators.error}</p>
            <button type="button" className="btn btn-ghost" onClick={reload}>
              {t.creators.retry}
            </button>
          </div>
        )}

        {creators && creators.length === 0 && <p className="notice">{t.creators.empty}</p>}

        {creators && creators.length > 0 && (
          <section aria-labelledby="roster-title">
            <SectionHead id="roster-title" title={t.creators.rosterTitle}>
              <span className="shead-count">{creators.length}</span>
            </SectionHead>
            <div className="cgrid">
              {creators.map((creator) => (
                <CreatorCard key={creator.id} creator={creator} />
              ))}
            </div>
          </section>
        )}

        <div className="cta-band reveal">
          <div>
            <p className="eyebrow">{t.creators.joinTitle}</p>
            <b>{t.creators.joinCopy}</b>
          </div>
          <Link className="btn btn-ink" to="/recrutement?role=creator">
            {t.creators.joinCta}
          </Link>
        </div>
      </section>
    </main>
  );
}
