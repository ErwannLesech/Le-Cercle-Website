import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { Reveal } from "@/components/home/HomeShared";
import { BrushUnderline, Hanko } from "@/components/ink/Ink";
import { PlayerMedallion } from "@/components/teams/PlayerMedallion";
import { PlayerPanel } from "@/components/teams/PlayerPanel";
import { TeamCircle, TeamStrip } from "@/components/teams/TeamCircle";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import type { Player } from "@/data/teams";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePlayersWithoutTeam, useTeams } from "@/hooks/useTeams";

/*
  Page Équipes : la structure s'appelle Le Cercle, ses équipes sont donc posées
  sur un même anneau, à égale distance du centre. L'anneau est la page ; les
  cartes en grille restent aux autres rubriques (actus, partenaires, créateurs).
*/

export function Teams() {
  const { t } = useI18n();
  usePageMeta(`${t.nav.teams} — Le Cercle`, t.teams.intro);
  const { teams, error, loading, reload } = useTeams();
  const { players: freeStaff } = usePlayersWithoutTeam();
  const [open, setOpen] = useState<Player | null>(null);

  return (
    <main id="main-content" className="site-container py-16 sm:py-20">
      <header>
        <span className="text-xs font-semibold uppercase tracking-[.18em] text-primary">Le Cercle</span>
        <h1 className="mt-4 font-display text-5xl sm:text-7xl">{t.nav.teams}</h1>
        <BrushUnderline className="mt-3 h-2 w-28 text-primary" />
        <p className="mt-6 max-w-xl text-muted-foreground">{t.teams.intro}</p>
      </header>

      <div className="mt-10 sm:mt-14" aria-busy={loading}>
        {loading && (
          <div className="mx-auto aspect-square w-full max-w-[600px] animate-pulse rounded-full border border-border bg-secondary" role="status" aria-label={t.loading} />
        )}

        {error && (
          <div role="alert" className="border border-border p-8 text-center">
            <p>{t.teams.error}</p>
            <Button variant="outline" className="mt-4" onClick={reload}>
              {t.teams.retry}
            </Button>
          </div>
        )}

        {teams && teams.length === 0 && (
          <p className="border border-border p-10 text-center text-muted-foreground">{t.teams.empty}</p>
        )}

        {teams && teams.length > 0 && (
          <Reveal>
            {/* Deux présentations du même contenu : une seule est dans le flux (display:none
                retire l'autre de la navigation clavier). */}
            <div className="hidden sm:block">
              <TeamCircle teams={teams} />
            </div>
            <div className="sm:hidden">
              <TeamStrip teams={teams} />
            </div>
          </Reveal>
        )}
      </div>

      {freeStaff && freeStaff.length > 0 && (
        <Reveal className="mt-20 sm:mt-24">
          <section aria-labelledby="free-staff-title">
            <div className="mb-6 flex items-center gap-4">
              <h2 id="free-staff-title" className="font-display text-3xl sm:text-4xl">
                {t.teams.freeStaffTitle}
              </h2>
              <span className="h-px flex-1 bg-border" />
              <span className="text-xs tabular-nums text-muted-foreground">{freeStaff.length}</span>
            </div>
            <p className="mb-8 max-w-xl text-sm text-muted-foreground">{t.teams.freeStaffIntro}</p>
            <div className="flex flex-wrap gap-x-6 gap-y-8">
              {freeStaff.map((player) => (
                <PlayerMedallion key={player.id} player={player} onOpen={setOpen} />
              ))}
            </div>
          </section>
        </Reveal>
      )}

      <div className="mt-20 grid gap-6 border border-border bg-surface p-6 sm:p-8 md:grid-cols-[auto_1fr_auto] md:items-center">
        <Hanko />
        <div>
          <h2 className="font-display text-3xl">{t.recruitmentTitle}</h2>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">{t.recruitmentCopy}</p>
        </div>
        <Button asChild size="lg">
          <Link to="/recrutement">
            {t.apply}
            <ArrowUpRight />
          </Link>
        </Button>
      </div>

      <PlayerPanel player={open} onClose={() => setOpen(null)} />
    </main>
  );
}
