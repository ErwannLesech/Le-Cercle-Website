import { ArrowUpRight, Radio } from "lucide-react";
import { Link } from "react-router-dom";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import { useLadder, useTeamStandings } from "@/hooks/useLadder";
import { TeamPodium } from "@/components/ladder/TeamPodium";
import { TopPlayers } from "@/components/ladder/TopPlayers";
import { listPartners } from "@/data/partners";
import { ROLE_KEYS } from "@/data/recruitment";
import { useAsync } from "@/hooks/useAsync";
import { PartnerLogo } from "@/components/partners/PartnerCards";
import { Button } from "@/components/ui/button";
import { STAFF_POSITIONS } from "@/data/teams";
import { useTeams } from "@/hooks/useTeams";
import { TeamMark } from "@/components/teams/TeamMark";
import { Reveal, SectionHeader } from "./HomeShared";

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

/** Nombre de logos de partenaires sur l'accueil ; le reste est sur la page Partenaires. */
const HOME_PARTNERS = 6;

/** Les équipes du Cercle, en une rangée cliquable : chacune mène à sa fiche. */
export function TeamsSection() {
  const { locale } = useI18n();
  const { teams } = useTeams();
  if (!teams || teams.length === 0) return null;
  const players = teams.flatMap((team) => team.players).filter((player) => !STAFF_POSITIONS.includes(player.position as never)).length;
  return (
    <Reveal>
      <section className="site-section site-container">
        <SectionHeader index="01" title={pick(HOME_COPY.teams.title, locale)} viewAllHref="/equipes" />
        <p className="-mt-3 mb-6 text-sm text-muted-foreground">
          {teams.length} {pick(HOME_COPY.teams.count, locale)}
          {players > 0 && ` · ${players} ${pick(HOME_COPY.figures.players, locale).toLowerCase()}`}
        </p>
        <ul className="grid grid-cols-2 gap-px overflow-hidden border border-border bg-border sm:grid-cols-4">
          {teams.map((team) => (
            <li key={team.id} className="bg-background">
              <Link
                to={`/equipes/${team.slug}`}
                className="group flex h-full flex-col items-center gap-3 px-3 py-6 text-center hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <TeamMark team={team} />
                <span className="font-display text-xl leading-tight group-hover:text-primary">{team.name}</span>
                {team.division && <span className="-mt-2 text-[11px] uppercase tracking-[.12em] text-muted-foreground">{team.division}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </Reveal>
  );
}

/** Partenaires (logos) et appel au recrutement, côte à côte. */
export function PartnersRecruitSection() {
  const { t } = useI18n();
  const { data } = useAsync(listPartners, []);
  // Aucun partenaire publié (ou API injoignable) : le recrutement occupe toute la largeur.
  const partners = (data ?? []).slice(0, HOME_PARTNERS);
  return (
    <Reveal>
      <section className="site-section site-container">
        <div className={partners.length > 0 ? "grid gap-10 lg:grid-cols-2" : ""}>
          {partners.length > 0 && (
            <div>
              <SectionHeader index="03" title={t.sections.partners} viewAllHref="/partenaires" />
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label={t.partnerLabel}>
                {partners.map((partner) => {
                  const className =
                    "partner-plate grid h-20 place-items-center border border-border p-3 transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
                  const logo = <PartnerLogo partner={partner} wordmarkClassName="text-xl" />;
                  return (
                    <li key={partner.id}>
                      {partner.url ? (
                        <a href={partner.url} target="_blank" rel="noopener sponsored" aria-label={`${partner.name} — ${t.external}`} className={className}>
                          {logo}
                        </a>
                      ) : (
                        <div role="img" aria-label={partner.name} className={className}>
                          {logo}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div>
            <SectionHeader index={partners.length > 0 ? "04" : "03"} title={t.sections.recruitment} viewAllHref="/recrutement" />
            <div className="flex flex-col justify-between gap-6 border border-border bg-surface p-6 sm:p-8">
              <div>
                <h3 className="font-display text-3xl sm:text-4xl">{t.recruitmentTitle}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{t.recruitmentCopy}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {ROLE_KEYS.filter((key) => key !== "other").map((key) => (
                    <span key={key} className="rounded-sm border border-border px-2.5 py-1 text-xs">
                      {t.recruitment.roles[key].label}
                    </span>
                  ))}
                </div>
              </div>
              <Button asChild size="lg" className="self-start">
                <Link to="/recrutement">
                  {t.apply}
                  <ArrowUpRight />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
    </Reveal>
  );
}
