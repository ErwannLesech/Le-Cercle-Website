import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PageHero } from "@/components/da/PageHero";
import { SectionHead } from "@/components/da/SectionHead";
import { TeamsScene } from "@/components/da/scenes";
import { useFiche } from "@/components/fiche/useFiche";
import { positionLabel } from "@/components/teams/PlayerMedallion";
import { JoinBanner, TeamBanner } from "@/components/teams/TeamBanner";
import { RosterPanel } from "@/components/teams/RosterPanel";
import { useI18n } from "@/contexts/AppProviders";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";
import { usePlayersWithoutTeam, useTeams } from "@/hooks/useTeams";
import { initialsOf } from "@/lib/format";
import { divisionOf } from "@/lib/teamFacts";

/*
  Page Équipes (DA « Saison 1 ») : une bannière par équipe, plus « Ta future équipe ». Choisir une bannière ouvre
  son effectif juste dessous ; la fiche complète (palmarès, chronologie) reste sur /equipes/<slug>. Le staff sans
  équipe est présenté à part, comme avant.
*/

/** « all » ou le texte d'une division. */
type Filter = string;
const ALL = "all";

export function Teams() {
  const { t } = useI18n();
  usePageMeta(`${t.nav.teams} — Le Cercle`, t.teams.intro);
  const { teams, error, loading, reload } = useTeams();
  const { players: freeStaff } = usePlayersWithoutTeam();
  const { openPlayer } = useFiche();
  const [filter, setFilter] = useState<Filter>(ALL);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  usePageMotion(root, [teams?.length, filter, freeStaff?.length]);

  // Les filtres sont les divisions saisies en administration, dans l'ordre où les équipes les portent.
  const divisions = useMemo(
    () => [...new Set((teams ?? []).map(divisionOf).filter((division): division is string => division !== null))],
    [teams],
  );
  const shown = useMemo(
    () => (teams ?? []).filter((team) => filter === ALL || divisionOf(team) === filter),
    [teams, filter],
  );
  const active = shown.find((team) => team.id === selectedId) ?? shown[0] ?? null;

  return (
    <main id="main-content" ref={root}>
      <PageHero
        scene={<TeamsScene />}
        breadcrumb={t.nav.teams}
        eyebrow={t.da.heroes.teams.eyebrow}
        title={t.nav.teams}
        lede={t.da.heroes.teams.lede}
      />

      <section className="psec wrap" aria-busy={loading}>
        {loading && (
          <div className="bgrid" role="status" aria-label={t.loading}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="bn skeleton" aria-hidden="true" />
            ))}
          </div>
        )}

        {error && (
          <div role="alert" className="notice">
            <p>{t.teams.error}</p>
            <button type="button" className="btn btn-ghost" onClick={reload}>
              {t.teams.retry}
            </button>
          </div>
        )}

        {teams && teams.length === 0 && <p className="notice">{t.teams.empty}</p>}

        {teams && teams.length > 0 && (
          <>
            {divisions.length > 1 && (
              <div className="filters" role="group" aria-label={t.da.teamFilterLabel}>
                {[ALL, ...divisions].map((key) => (
                  <button key={key} type="button" className="chip" aria-pressed={filter === key} onClick={() => setFilter(key)}>
                    {key === ALL ? t.da.teamFilterAll : key}
                  </button>
                ))}
              </div>
            )}
            <div className="bgrid">
              {shown.map((team) => (
                <TeamBanner key={team.id} team={team} pressed={active?.id === team.id} onSelect={() => setSelectedId(team.id)} />
              ))}
              <JoinBanner />
            </div>
            <div className="rpanel" aria-live="polite">
              {active && <RosterPanel key={active.id} team={active} />}
            </div>
          </>
        )}

        {freeStaff && freeStaff.length > 0 && (
          <section className="free-staff" aria-labelledby="free-staff-title">
            <SectionHead id="free-staff-title" title={t.teams.freeStaffTitle}>
              <span className="shead-count">{freeStaff.length}</span>
            </SectionHead>
            <p className="free-staff-intro">{t.teams.freeStaffIntro}</p>
            <div className="fi-chips">
              {freeStaff.map((player) => (
                <button
                  key={player.id}
                  type="button"
                  className="champ staff-chip"
                  aria-label={t.teams.openPlayer.replace("%s", player.handle)}
                  onClick={() => openPlayer(player.handle, { player, team: null })}
                >
                  <i aria-hidden="true">
                    {player.avatar_url ? (
                      <img src={player.avatar_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    ) : (
                      initialsOf(player.handle)
                    )}
                  </i>
                  {player.handle}
                  <small>{positionLabel(player.position, t.teams.positions)}</small>
                </button>
              ))}
            </div>
          </section>
        )}

        <div className="cta-band reveal">
          <div>
            <p className="eyebrow">{t.recruitmentTitle}</p>
            <b>{t.recruitmentCopy}</b>
          </div>
          <Link className="btn btn-ink" to="/recrutement">
            {t.apply}
          </Link>
        </div>
      </section>
    </main>
  );
}
