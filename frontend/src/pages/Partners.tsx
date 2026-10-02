import { useRef } from "react";
import { PageHero } from "@/components/da/PageHero";
import { SectionHead } from "@/components/da/SectionHead";
import { PartnersScene } from "@/components/da/scenes";
import { PartnerCard, PartnerFeature, PartnerTile } from "@/components/partners/PartnerCards";
import { TierMark } from "@/components/partners/PartnerRings";
import { useI18n } from "@/contexts/AppProviders";
import { groupByTier, listPartners, type Partner, type PartnerTier } from "@/data/partners";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";

const tierAnchor = (tier: PartnerTier) => `niveau-${tier}`;
const rank = (index: number) => String(index + 1).padStart(2, "0");
const CONTACT = "mailto:contact@lecercle.example";

export function Partners() {
  const { t } = useI18n();
  usePageMeta(`${t.nav.partners} — Le Cercle`, t.partners.intro);
  const { data, error, loading, reload } = useAsync(listPartners, []);
  const root = useRef<HTMLElement>(null);
  usePageMotion(root, [data?.length]);
  const groups = groupByTier(data ?? []);
  const tierName = (tier: PartnerTier, count: number) =>
    count > 1 ? t.partners.tiers[tier].plural : t.partners.tiers[tier].name;
  const offer = t.da.partners;

  return (
    <main id="main-content" ref={root}>
      <PageHero
        scene={<PartnersScene />}
        breadcrumb={t.nav.partners}
        eyebrow={t.da.heroes.partners.eyebrow}
        title={t.nav.partners}
        lede={t.da.heroes.partners.lede}
      />

      <section className="psec wrap" aria-live="polite" aria-busy={loading}>
        {groups.length > 1 && (
          <nav aria-label={t.partners.levelsLabel} className="filters">
            {groups.map(({ tier, items }, index) => (
              <a key={tier} href={`#${tierAnchor(tier)}`} className="chip chip-link">
                <TierMark tier={tier} className="size-5" />
                <span>{rank(index)}</span>
                {tierName(tier, items.length)}
                <small>{items.length}</small>
              </a>
            ))}
          </nav>
        )}

        {loading && <div className="skeleton-block" role="status" aria-label={t.loading} />}

        {error && (
          <div className="notice">
            <p>{t.partners.error}</p>
            <button type="button" className="btn btn-ghost" onClick={reload}>
              {t.partners.retry}
            </button>
          </div>
        )}

        {data && data.length === 0 && <p className="notice">{t.partners.empty}</p>}

        <div className="tier-stack">
          {groups.map(({ tier, items }, index) => (
            <section key={tier} id={tierAnchor(tier)} aria-labelledby={`${tierAnchor(tier)}-title`} className="tier-block">
              <SectionHead num={rank(index)} id={`${tierAnchor(tier)}-title`} title={tierName(tier, items.length)} />
              <p className="tier-tagline">{t.partners.tiers[tier].tagline}</p>
              <TierItems tier={tier} items={items} />
            </section>
          ))}
        </div>

        <div className="offer">
          <div className="offer-copy reveal">
            <p className="eyebrow">{offer.eyebrow}</p>
            <h2 className="display">{offer.title}</h2>
            <p>{offer.copy}</p>
            <a className="btn btn-ink" href={CONTACT}>
              {offer.cta}
            </a>
          </div>
          <ul className="reveal-stagger">
            {offer.points.map((point, index) => (
              <li key={point.title}>
                <i>{rank(index)}</i>
                <span>
                  <b>{point.title}</b>
                  <br />
                  <span className="offer-note">{point.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}

function TierItems({ tier, items }: { tier: PartnerTier; items: Partner[] }) {
  if (tier === "title")
    return (
      <div className="space-y-4">
        {items.map((partner) => (
          <PartnerFeature key={partner.id} partner={partner} />
        ))}
      </div>
    );
  if (tier === "official")
    return (
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {items.map((partner) => (
          <PartnerCard key={partner.id} partner={partner} />
        ))}
      </div>
    );
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((partner) => (
        <PartnerTile key={partner.id} partner={partner} />
      ))}
    </div>
  );
}
