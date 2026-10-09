import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { CalendarDays, Gamepad2, Shield, Users } from "lucide-react";
import { Reveal } from "@/components/home/HomeShared";
import { Enso } from "@/components/ink/Ink";
import { useFiche } from "@/components/fiche/useFiche";
import { Roster } from "@/components/teams/Roster";
import { TeamMark } from "@/components/teams/TeamMark";
import { TeamHonours, TeamTimeline } from "@/components/teams/TeamStory";
import { useI18n } from "@/contexts/AppProviders";
import { ApiError } from "@/data/http";
import { honours, localizedTeam } from "@/data/teams";
import { usePageMeta, useNoIndex } from "@/hooks/usePageMeta";
import { useTeam } from "@/hooks/useTeams";
import { ORGANIZATION_ID, SITE_URL, absoluteUrl, clip } from "@/lib/seo";
import { teamColorVars } from "@/lib/teamStyle";
import { cn } from "@/lib/utils";

/*
  Fiche d'une équipe : identité, effectif rangé par poste, palmarès et
  chronologie. Le contenu vient entièrement de l'administration - les résultats
  ne sont pas déduits des événements (impossible d'y reconnaître une équipe
  saisie en texte libre).
*/

function Fact({ icon: Icon, label, children }: { icon: typeof Users; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0">
        <dt className="text-[10px] font-semibold uppercase tracking-[.12em] text-muted-foreground">{label}</dt>
        <dd className="mt-0.5 text-sm">{children}</dd>
      </div>
    </div>
  );
}

function Section({
  id,
  title,
  className,
  children,
}: {
  id: string;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("scroll-mt-28", className)}>
      <div className="mb-6 flex items-center gap-4">
        <h2 id={`${id}-title`} className="font-display text-3xl sm:text-4xl">
          {title}
        </h2>
        <span className="h-px flex-1 bg-border" />
      </div>
      {children}
    </section>
  );
}

export function TeamDetail() {
  const { slug } = useParams();
  const { t, locale } = useI18n();
  const { team, error, loading, reload } = useTeam(slug);
  const { openPlayer } = useFiche();
  const notFound = error instanceof ApiError && error.status === 404;
  const content = team ? localizedTeam(team, locale) : null;
  usePageMeta(
    team ? `${team.name} - Le Cercle` : `${t.nav.teams} - Le Cercle`,
    clip(content?.description) ?? t.teams.intro,
    {
      image: team?.banner_url ?? team?.logo_url,
      jsonLd: team
        ? {
            "@context": "https://schema.org",
            "@type": "SportsTeam",
            name: team.name,
            sport: team.game,
            url: `${SITE_URL}/equipes/${team.slug}`,
            description: clip(content?.description),
            logo: team.logo_url ? absoluteUrl(team.logo_url) : undefined,
            foundingDate: team.founded_on ?? undefined,
            parentOrganization: { "@id": ORGANIZATION_ID },
          }
        : null,
    },
  );
  useNoIndex(notFound);

  return (
    <main id="main-content" className="detail wrap">
      <nav className="crumb" aria-label={t.da.breadcrumb}>
        <Link to="/">{t.nav.home}</Link> / <Link to="/equipes">{t.nav.teams}</Link>
        {team && ` / ${team.name}`}
      </nav>

      {loading && (
        <div className="mt-8 animate-pulse space-y-6" role="status" aria-label={t.loading}>
          <div className="h-40 border border-border bg-secondary" />
          <div className="h-64 border border-border bg-secondary" />
        </div>
      )}

      {error && (
        <div role="alert" className="mt-8 border border-border p-10 text-center">
          <p>{notFound ? t.teams.notFound : t.teams.error}</p>
          {!notFound && (
            <button type="button" className="btn btn-ghost mt-4" onClick={reload}>
              {t.teams.retry}
            </button>
          )}
        </div>
      )}

      {team && content && (
        <article className="mt-8">
          {/* Sans bandeau téléversé : aplat de la couleur de l'équipe, encre calculée pour rester lisible. */}
          <header
            className={cn("team-header", !team.banner_url && teamColorVars(team.color) && "has-team-color")}
            style={team.banner_url ? undefined : teamColorVars(team.color)}
          >
            {team.banner_url ? (
              <img src={team.banner_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="team-banner" />
            ) : (
              <Enso className={cn("team-header-enso", teamColorVars(team.color) ? "opacity-20" : "text-primary/15")} />
            )}
            <div className="relative">
              <div className="flex items-end gap-5">
                {team.logo_url ? (
                  <img src={team.logo_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="team-header-logo" />
                ) : (
                  <TeamMark team={team} className="team-mark-header" />
                )}
                <div className="min-w-0">
                  <p className="team-header-kicker text-xs font-semibold uppercase tracking-[.18em] text-primary">Le Cercle</p>
                  <h1 className="mt-2 font-display text-4xl leading-none sm:text-6xl">{team.name}</h1>
                  <img className="uline team-uline ink" src="/img/underline.webp" alt="" />
                </div>
              </div>
              {content.tagline && <p className="mt-5 max-w-2xl team-header-tagline font-brush text-lg text-muted-foreground">{content.tagline}</p>}
            </div>
          </header>

          {/*
            L'identité de l'équipe à gauche, son histoire à droite : la chronologie
            se lit dès le haut de la page, sans avoir à passer tout l'effectif
            (retour du 2026-09-23). En colonne, la frise passe en mode compact.
          */}
          <div className="mt-8 grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,24rem)] lg:gap-14">
            <div className="min-w-0">
              <dl className="grid gap-5 border-y border-border py-5 sm:grid-cols-2">
                {team.division && (
                  <Fact icon={Shield} label="Division">
                    {team.division}
                  </Fact>
                )}
                <Fact icon={Gamepad2} label={locale === "fr" ? "Jeu" : "Game"}>
                  {team.game}
                </Fact>
                {team.founded_on && (
                  <Fact icon={CalendarDays} label={locale === "fr" ? "Création" : "Founded"}>
                    {new Date(team.founded_on).getFullYear()}
                  </Fact>
                )}
                <Fact icon={Users} label={locale === "fr" ? "Effectif" : "Roster"}>
                  {team.players.length === 1
                    ? t.teams.onePlayer
                    : t.teams.playerCount.replace("%s", String(team.players.length))}
                </Fact>
              </dl>

              {content.description && (
                <p className="mt-8 text-lg leading-relaxed text-muted-foreground">{content.description}</p>
              )}

              <Reveal>
                <Section id="roster" title={t.teams.rosterTitle} className="team-split-roster mt-12">
                  <Roster players={team.players} onOpen={(player) => openPlayer(player.handle, { player, team })} />
                </Section>
              </Reveal>

              {honours(team.milestones).length > 0 && (
                <Reveal>
                  <Section id="honours" title={t.teams.honoursTitle} className="mt-12">
                    <TeamHonours milestones={team.milestones} />
                  </Section>
                </Reveal>
              )}
            </div>

            {/* Le trait court sur toute la hauteur ; la frise, elle, reste collée sous
                l'en-tête pendant qu'on parcourt l'effectif : peu ou beaucoup de jalons,
                la colonne n'a jamais de vide à combler. */}
            <div className="min-w-0 lg:border-l lg:border-border lg:pl-10">
              <div className="lg:sticky lg:top-24">
                <Section id="timeline" title={t.teams.timelineTitle}>
                  <TeamTimeline milestones={team.milestones} compact />
                </Section>
              </div>
            </div>
          </div>
        </article>
      )}

    </main>
  );
}
