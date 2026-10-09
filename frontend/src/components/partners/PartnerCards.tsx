import { useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { Enso, InkWash } from "@/components/ink/Ink";
import { TierMark } from "@/components/partners/PartnerRings";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { localizedPartner, type Partner, type PartnerTier } from "@/data/partners";
import { cn } from "@/lib/utils";

/*
  Trois présentations, de la plus à la moins mise en avant : le partenaire
  principal (grand panneau), les partenaires officiels (fiches), les soutiens
  (pastilles). Chaque fiche est entièrement cliquable vers le site du
  partenaire (lien étiré, comme les cartes d'actualités) et reste une simple
  fiche, sans lien, tant qu'aucune adresse n'est renseignée.
*/

/** Logo sur sa plaque claire ; à défaut de logo (ou s'il ne charge pas) : le nom, en lettres d'impact. */
export function PartnerLogo({
  partner,
  wordmarkClassName = "text-2xl",
  className,
}: {
  partner: Pick<Partner, "name" | "logo_url">;
  wordmarkClassName?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (partner.logo_url && failed !== partner.logo_url)
    return (
      <img
        src={partner.logo_url}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(partner.logo_url)}
        className={cn(
          "max-h-full max-w-full object-contain transition-transform duration-500 group-hover:scale-[1.04]",
          className,
        )}
      />
    );
  return <span className={cn("px-4 text-center font-display leading-tight", wordmarkClassName)}>{partner.name}</span>;
}

/** Lien vers le site du partenaire, étiré sur toute la fiche (le parent doit être `relative`). */
function VisitLink({ partner, className, children }: { partner: Partner; className?: string; children: ReactNode }) {
  const { t } = useI18n();
  if (!partner.url) return <span className={className}>{children}</span>;
  return (
    <a
      href={partner.url}
      target="_blank"
      // `sponsored` : lien commercial, au sens des recommandations des moteurs de recherche.
      rel="noopener sponsored"
      aria-label={`${t.partners.visitSite.replace("%s", partner.name)} - ${t.external}`}
      className={cn(
        "after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring",
        className,
      )}
    >
      {children}
    </a>
  );
}

/** « GAMING · Partenaire depuis 2025 » (chaque morceau est facultatif). */
function PartnerMeta({ partner }: { partner: Partner }) {
  const { t, locale } = useI18n();
  const parts = [
    localizedPartner(partner, locale).category,
    partner.since_year ? t.partners.since.replace("%s", String(partner.since_year)) : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="text-[10px] font-semibold uppercase tracking-[.08em] text-muted-foreground">{parts.join(" · ")}</p>;
}

/** Niveau « principal » : grand panneau, logo en majesté sur un ensō en filigrane. */
export function PartnerFeature({ partner }: { partner: Partner }) {
  const { t, locale } = useI18n();
  const { description } = localizedPartner(partner, locale);
  return (
    <article className="group relative overflow-hidden border border-border bg-surface">
      <InkWash />
      <div className="relative grid gap-8 p-5 sm:p-8 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] md:items-center md:gap-12 lg:p-10">
        <div className="partner-plate relative grid aspect-[4/3] place-items-center overflow-hidden border border-border p-8 sm:p-12">
          <Enso className="absolute left-1/2 top-1/2 size-[135%] -translate-x-1/2 -translate-y-1/2 text-primary/10" />
          <div className="relative grid size-full place-items-center">
            <PartnerLogo partner={partner} wordmarkClassName="text-4xl sm:text-5xl" />
          </div>
        </div>
        <div>
          <div className="flex items-center gap-3">
            <TierMark tier="title" className="size-7" />
            <span className="text-[10px] font-semibold uppercase tracking-[.18em] text-primary">
              {t.partners.tiers.title.name}
            </span>
          </div>
          <h3 className="mt-5 font-display text-5xl leading-[.95] sm:text-6xl lg:text-7xl">{partner.name}</h3>
          <div className="mt-4">
            <PartnerMeta partner={partner} />
          </div>
          {description && <p className="mt-6 max-w-prose leading-relaxed text-muted-foreground">{description}</p>}
          {partner.url && (
            // `!` : la règle globale `a { color: inherit }` (theme.css) l'emporte sinon sur le texte du bouton.
            <Button asChild size="lg" className="mt-8 text-primary-foreground!">
              <VisitLink partner={partner}>
                {t.partners.visit}
                <ArrowUpRight />
              </VisitLink>
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}

/** Niveau « officiel » : fiche avec logo, présentation et lien. */
export function PartnerCard({ partner }: { partner: Partner }) {
  const { t, locale } = useI18n();
  const { description } = localizedPartner(partner, locale);
  return (
    <article className="group relative flex flex-col border border-border bg-surface p-4 transition-colors hover:border-foreground">
      <div className="partner-plate grid aspect-[16/9] place-items-center overflow-hidden border border-border p-6">
        <PartnerLogo partner={partner} wordmarkClassName="text-3xl" />
      </div>
      <div className="mt-5 flex flex-1 flex-col">
        <PartnerMeta partner={partner} />
        <h3 className="mt-3 font-display text-3xl leading-tight">{partner.name}</h3>
        {description && <p className="mt-3 line-clamp-4 text-sm leading-relaxed text-muted-foreground">{description}</p>}
        {partner.url && (
          <VisitLink partner={partner} className="mt-auto inline-flex items-center gap-1.5 pt-5 text-sm font-medium">
            <span className="border-b border-transparent group-hover:border-primary group-hover:text-primary">
              {t.partners.visit}
            </span>
            <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
          </VisitLink>
        )}
      </div>
    </article>
  );
}

/** Niveau « soutien » : pastille compacte (logo + nom). */
export function PartnerTile({ partner }: { partner: Partner }) {
  const { locale } = useI18n();
  const { category } = localizedPartner(partner, locale);
  return (
    <article className="group relative">
      <div className="partner-plate relative grid aspect-[3/2] place-items-center overflow-hidden border border-border p-5 transition-colors group-hover:border-primary">
        <PartnerLogo partner={partner} wordmarkClassName="text-xl" />
        {partner.url && (
          <ArrowUpRight
            aria-hidden="true"
            className="absolute right-2 top-2 size-3.5 text-primary opacity-0 transition-opacity group-hover:opacity-100"
          />
        )}
      </div>
      <h3 className="mt-2.5 truncate text-xs font-semibold">
        <VisitLink partner={partner}>{partner.name}</VisitLink>
      </h3>
      {category && <p className="truncate text-[10px] uppercase tracking-[.08em] text-muted-foreground">{category}</p>}
    </article>
  );
}

/** Présentation d'un partenaire selon son niveau (aperçu de l'administration compris). */
export function PartnerItem({ partner, tier = partner.tier }: { partner: Partner; tier?: PartnerTier }) {
  if (tier === "title") return <PartnerFeature partner={partner} />;
  if (tier === "official") return <PartnerCard partner={partner} />;
  return <PartnerTile partner={partner} />;
}
