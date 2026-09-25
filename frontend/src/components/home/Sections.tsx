import { ArrowUpRight, Radio } from "lucide-react";
import { Link } from "react-router-dom";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import { useLadder, useTeamStandings } from "@/hooks/useLadder";
import { TeamPodium } from "@/components/ladder/TeamPodium";
import { TopPlayers } from "@/components/ladder/TopPlayers";
import { useHighlights } from "@/hooks/useEvents";
import { EventRow } from "@/components/events/EventCards";
import { listPartners } from "@/data/partners";
import { listPosts } from "@/data/posts";
import { ROLE_KEYS } from "@/data/recruitment";
import { useAsync } from "@/hooks/useAsync";
import { useCreators } from "@/hooks/useCreators";
import { CreatorCard } from "@/components/creators/CreatorCards";
import { PartnerLogo } from "@/components/partners/PartnerCards";
import { PostCard } from "@/components/news/PostCard";
import { Hanko } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { Reveal, SectionHeader } from "./HomeShared";

const HOME_NEWS_COUNT = 3;
// Chaque moitié du bandeau défilant doit dépasser la largeur d'écran, sinon la boucle laisse un vide.
const MARQUEE_MIN_ITEMS = 8;

export function NewsSection() {
  const { t } = useI18n();
  const { data, error, loading } = useAsync(() => listPosts({ limit: HOME_NEWS_COUNT }), []);
  const items = data?.items ?? [];
  return (
    <Reveal>
      <section className="site-section site-container">
        <SectionHeader index="05" title={t.sections.news} viewAllHref="/actualites" />
        {items.length > 0 ? (
          <div className="grid gap-px overflow-hidden border border-border bg-border md:grid-cols-3">
            {items.map((post, i) => (
              <PostCard key={post.id} post={post} index={i} />
            ))}
            {/* Cases vides : la grille reste pleine (sinon le fond de séparation apparaît). */}
            {Array.from({ length: HOME_NEWS_COUNT - items.length }, (_, i) => (
              <div key={`filler-${i}`} aria-hidden="true" className="hidden bg-background md:block" />
            ))}
          </div>
        ) : (
          !loading && (
            <p className="border border-border p-8 text-center text-sm text-muted-foreground">
              {error ? t.news.error : t.news.empty}
            </p>
          )
        )}
      </section>
    </Reveal>
  );
}

/** Nombre d'événements listés sur l'accueil ; le reste est sur la page Events. */
const HOME_EVENTS = 4;

export function EventsSection() {
  const { t } = useI18n();
  const { ongoing, upcoming, recent } = useHighlights();
  const items = [...ongoing, ...upcoming, ...recent].slice(0, HOME_EVENTS);
  // Aucun événement publié (ou API injoignable) : la section disparaît plutôt que d'afficher un vide.
  if (items.length === 0) return null;
  return (
    <Reveal>
      <section className="site-section site-container">
        <SectionHeader index="04" title={t.sections.events} viewAllHref="/events" />
        <div className="border-t border-border">
          {items.map((event) => (
            <EventRow key={event.id} event={event} />
          ))}
        </div>
      </section>
    </Reveal>
  );
}

/**
 * Aperçu du classement : podium des équipes et top des joueurs, lus en base (mêmes blocs
 * que la page Classement). Rien à montrer (API injoignable, aucun compte) : la section disparaît.
 */
export function LadderSection() {
  const { t, locale } = useI18n();
  const { accounts, error, loading } = useLadder();
  const { standings } = useTeamStandings();
  if (error || (!loading && (!accounts || accounts.length === 0))) return null;
  const inGame = accounts?.filter((account) => account.is_in_game).length ?? 0;
  return (
    <Reveal>
      <section className="site-section site-container">
        <SectionHeader index="02" title={t.sections.ladder} viewAllHref="/classement" />
        {inGame > 0 && (
          <Link
            to="/classement"
            className="-mt-3 mb-6 inline-flex items-center gap-2 border border-primary/60 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Radio className="size-3.5 animate-pulse" aria-hidden="true" />
            {inGame} {pick(HOME_COPY.ladder.inGame, locale)}
          </Link>
        )}
        {loading || !accounts ? (
          <div className="h-64 animate-pulse border border-border bg-surface" role="status" aria-label={t.loading} />
        ) : (
          <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
            {standings && <TeamPodium standings={standings} />}
            <TopPlayers accounts={accounts} />
          </div>
        )}
      </section>
    </Reveal>
  );
}

/** Nombre de créateurs montrés sur l'accueil (une rangée) ; le reste est sur la page Créateurs. */
const HOME_CREATORS = 4;

export function CreatorsSection() {
  const { t } = useI18n();
  const { creators } = useCreators();
  // Aucun créateur publié (ou API injoignable) : la section disparaît plutôt que d'afficher un vide.
  if (!creators || creators.length === 0) return null;
  return (
    <Reveal>
      <section className="site-section site-container">
        <SectionHeader index="03" title={t.sections.creators} viewAllHref="/createurs" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* Les créateurs en direct passent en premier (ordre de l'API). */}
          {creators.slice(0, HOME_CREATORS).map((creator) => (
            <CreatorCard key={creator.id} creator={creator} compact />
          ))}
        </div>
      </section>
    </Reveal>
  );
}

export function PartnersSection() {
  const { t } = useI18n();
  const { data } = useAsync(listPartners, []);
  // Aucun partenaire publié (ou API injoignable) : la section disparaît plutôt
  // que d'afficher un bandeau vide.
  if (!data || data.length === 0) return null;
  const half = Array.from({ length: Math.ceil(MARQUEE_MIN_ITEMS / data.length) }, () => data).flat();
  return (
    <Reveal>
      <section className="site-section">
        <div className="site-container">
          <SectionHeader index="06" title={t.sections.partners} viewAllHref="/partenaires" />
        </div>
        <div className="marquee border-y border-border bg-surface py-7" aria-label={t.partnerLabel}>
          <div className="marquee-track">
            {[...half, ...half].map((partner, index) => {
              // La seconde moitié ne sert qu'à la boucle : ignorée des lecteurs d'écran et du clavier.
              const repeated = index >= half.length;
              const className =
                "partner-plate mx-3 grid h-16 w-44 shrink-0 place-items-center border border-border p-3 transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
              const logo = <PartnerLogo partner={partner} wordmarkClassName="text-xl" />;
              return partner.url ? (
                <a
                  key={index}
                  href={partner.url}
                  target="_blank"
                  rel="noopener sponsored"
                  aria-label={`${partner.name} — ${t.external}`}
                  aria-hidden={repeated || undefined}
                  tabIndex={repeated ? -1 : undefined}
                  className={className}
                >
                  {logo}
                </a>
              ) : (
                <div key={index} role="img" aria-label={partner.name} aria-hidden={repeated || undefined} className={className}>
                  {logo}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </Reveal>
  );
}

export function RecruitmentSection() {
  const { t } = useI18n();
  return (
    <Reveal>
      <section className="site-section site-container">
        <SectionHeader index="07" title={t.sections.recruitment} viewAllHref="/recrutement" />
        <div className="grid gap-8 border border-border bg-surface p-6 sm:p-9 lg:grid-cols-[auto_1fr_auto] lg:items-center">
          <Hanko />
          <div>
            <h3 className="font-display text-4xl">{t.recruitmentTitle}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{t.recruitmentCopy}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              {ROLE_KEYS.filter((key) => key !== "other").map((key) => (
                <span key={key} className="rounded-sm border border-border px-2.5 py-1 text-xs">
                  {t.recruitment.roles[key].label}
                </span>
              ))}
            </div>
          </div>
          <Button asChild size="lg">
            <Link to="/recrutement">
              {t.apply}
              <ArrowUpRight />
            </Link>
          </Button>
        </div>
      </section>
    </Reveal>
  );
}
