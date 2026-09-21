import { BrushUnderline } from "@/components/ink/Ink";
import { PartnerCard, PartnerFeature, PartnerTile } from "@/components/partners/PartnerCards";
import { PartnerRings, TierMark } from "@/components/partners/PartnerRings";
import { Reveal } from "@/components/home/HomeShared";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { groupByTier, listPartners, type Partner, type PartnerTier } from "@/data/partners";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";

const tierAnchor = (tier: PartnerTier) => `niveau-${tier}`;
const rank = (index: number) => String(index + 1).padStart(2, "0");

export function Partners() {
  const { t } = useI18n();
  usePageMeta(`${t.nav.partners} — Le Cercle`, t.partners.intro);
  const { data, error, loading, reload } = useAsync(listPartners, []);
  const groups = groupByTier(data ?? []);
  const tierName = (tier: PartnerTier, count: number) =>
    count > 1 ? t.partners.tiers[tier].plural : t.partners.tiers[tier].name;

  return (
    <main id="main-content" className="site-container py-16 sm:py-20">
      <header className="grid gap-10 md:grid-cols-[minmax(0,1fr)_260px] md:items-center lg:grid-cols-[minmax(0,1fr)_320px]">
        <div>
          <span className="text-xs font-semibold uppercase tracking-[.18em] text-primary">Le Cercle</span>
          <h1 className="mt-4 font-display text-5xl sm:text-7xl">{t.nav.partners}</h1>
          <BrushUnderline className="mt-3 h-2 w-28 text-primary" />
          <p className="mt-6 max-w-xl text-muted-foreground">{t.partners.intro}</p>

          {groups.length > 1 && (
            <nav aria-label={t.partners.levelsLabel} className="mt-10">
              <ul className="flex flex-wrap gap-x-8 gap-y-3">
                {groups.map(({ tier, items }, index) => (
                  <li key={tier}>
                    <a
                      href={`#${tierAnchor(tier)}`}
                      className="group inline-flex items-center gap-2.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <TierMark tier={tier} />
                      <span className="font-display text-primary">{rank(index)}</span>
                      <span className="border-b border-transparent group-hover:border-foreground">{tierName(tier, items.length)}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">{items.length}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </div>
        <PartnerRings active={groups.map((group) => group.tier)} className="hidden max-w-[320px] justify-self-end md:block" />
      </header>

      <div className="mt-14 space-y-20 sm:mt-20" aria-live="polite" aria-busy={loading}>
        {loading && (
          <div className="animate-pulse space-y-4" role="status" aria-label={t.loading}>
            <div className="h-72 border border-border bg-secondary" />
            <div className="grid gap-4 md:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="aspect-[4/3] border border-border bg-secondary" />
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="border border-border p-8 text-center">
            <p>{t.partners.error}</p>
            <Button variant="outline" className="mt-4" onClick={reload}>
              {t.partners.retry}
            </Button>
          </div>
        )}

        {data && data.length === 0 && (
          <p className="border border-border p-10 text-center text-muted-foreground">{t.partners.empty}</p>
        )}

        {groups.map(({ tier, items }, index) => (
          <Reveal key={tier}>
            <section id={tierAnchor(tier)} aria-labelledby={`${tierAnchor(tier)}-title`} className="scroll-mt-28">
              <TierHeader index={rank(index)} tier={tier} id={`${tierAnchor(tier)}-title`} title={tierName(tier, items.length)} />
              <TierItems tier={tier} items={items} />
            </section>
          </Reveal>
        ))}
      </div>
    </main>
  );
}

function TierHeader({ index, tier, id, title }: { index: string; tier: PartnerTier; id: string; title: string }) {
  const { t } = useI18n();
  return (
    <div className="mb-8">
      <div className="mb-4 flex items-center gap-4">
        <span className="font-display text-sm text-primary">{index}</span>
        <span className="h-px flex-1 bg-border" />
        <TierMark tier={tier} className="size-7" />
      </div>
      <h2 id={id} className="font-display text-3xl sm:text-4xl">
        {title}
      </h2>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">{t.partners.tiers[tier].tagline}</p>
    </div>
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
