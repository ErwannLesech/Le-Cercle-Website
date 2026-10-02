import { useEffect, useRef, useState } from "react";
import { PageHero } from "@/components/da/PageHero";
import { LadderScene } from "@/components/da/scenes";
import { LadderFreshness } from "@/components/ladder/LadderFreshness";
import { LadderTable } from "@/components/ladder/LadderTable";
import { LiveTiles } from "@/components/ladder/LiveTiles";
import { PlayerPodium, RankBars, TeamPodium } from "@/components/ladder/Podiums";
import { RoleLeaders } from "@/components/ladder/RoleLeaders";
import { TeamStandings } from "@/components/ladder/TeamStandings";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import { useLadder, useLiveGames, useSyncStatus, useTeamStandings } from "@/hooks/useLadder";
import { usePageMeta } from "@/hooks/usePageMeta";
import { usePageMotion } from "@/hooks/usePageMotion";

type Tab = "ladder" | "podium" | "live";

/*
  Classement SoloQ (DA « Saison 1 ») : la cascade et le bassin aux carpes en hero, puis trois onglets, comme avant la
  refonte — Classement (le tableau complet : recherche, filtres, tris), Podium (les trois premières équipes puis les
  trois premiers joueurs, chacun suivi des places suivantes, et les meilleurs par poste) et « En ce moment » (parties
  en cours). Un clic sur un joueur ouvre sa fiche au centre de l'écran. Rien n'est lu chez Riot au rendu : tout vient de la base (contrainte n°1 du CLAUDE.md).
*/
export function Ladder() {
  const { t, locale } = useI18n();
  usePageMeta(`${t.nav.ladder} — Le Cercle`, t.ladderPage.intro);
  const { accounts, error, loading, reload } = useLadder();
  const { standings, reload: reloadStandings } = useTeamStandings();
  const { games } = useLiveGames();
  const { status } = useSyncStatus();
  const [tab, setTab] = useState<Tab>("ladder");
  const root = useRef<HTMLElement>(null);
  usePageMotion(root, [accounts?.length, standings?.length, tab]);

  // La synchronisation automatique (5 min) ne pousse rien : on la détecte en
  // comparant, à chaque avancement de la file, l'identifiant du dernier job
  // « ladder » terminé à celui déjà connu, et on ne recharge que s'il a changé.
  const lastKnownJobId = useRef<string | null>(null);
  useEffect(() => {
    const lastFinished = status?.jobs.find((job) => job.scope === "ladder" && job.state === "done");
    if (!lastFinished) return;
    if (lastKnownJobId.current === null) {
      lastKnownJobId.current = lastFinished.id;
      return;
    }
    if (lastKnownJobId.current !== lastFinished.id) {
      lastKnownJobId.current = lastFinished.id;
      reload();
      reloadStandings();
    }
  }, [status, reload, reloadStandings]);

  function openLive(accountId: string) {
    setTab("live");
    requestAnimationFrame(() => {
      document.getElementById(`live-${accountId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "ladder", label: t.ladderPage.tabLadder },
    { key: "podium", label: t.ladderPage.tabPodium },
    { key: "live", label: t.ladderPage.tabLive },
  ];

  return (
    <main id="main-content" ref={root}>
      <PageHero
        scene={<LadderScene />}
        breadcrumb={t.nav.ladder}
        eyebrow={t.da.heroes.ladder.eyebrow}
        title={t.nav.ladder}
        lede={t.da.heroes.ladder.lede}
      />

      <section className="psec wrap" aria-busy={loading}>
        <div className="ladder-head">
          <p className="ladder-intro">{t.ladderPage.intro}</p>
          <LadderFreshness status={status} />
        </div>

        {loading && <div className="skeleton-block" role="status" aria-label={t.loading} />}

        {error && (
          <div role="alert" className="notice">
            <p>{t.ladderPage.error}</p>
            <button type="button" className="btn btn-ghost" onClick={reload}>
              {t.ladderPage.retry}
            </button>
          </div>
        )}

        {accounts && accounts.length === 0 && <p className="notice">{t.ladderPage.empty}</p>}

        {accounts && accounts.length > 0 && (
          <>
            <div className="tabs" role="tablist" aria-label={t.da.ladder.tabsLabel}>
              {tabs.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  className="chip"
                  role="tab"
                  id={`ladder-tab-${key}`}
                  aria-selected={tab === key}
                  aria-pressed={tab === key}
                  aria-controls={`ladder-pane-${key}`}
                  onClick={() => setTab(key)}
                >
                  {label}
                  {key === "live" && games && games.length > 0 && <span className="chip-count">{games.length}</span>}
                </button>
              ))}
            </div>

            <div role="tabpanel" id={`ladder-pane-${tab}`} aria-labelledby={`ladder-tab-${tab}`}>
              {tab === "ladder" && <LadderTable accounts={accounts} onOpenLive={openLive} />}
              {tab === "podium" && (
                <>
                  <section className="rk-block" aria-label={t.ladderPage.podiumTitle}>
                    <p className="rk-label">{pick(HOME_COPY.ladder.teamPodium, locale)}</p>
                    <TeamPodium standings={standings ?? []} />
                    <TeamStandings standings={standings ?? []} skip={3} />
                  </section>
                  <section className="rk-block" aria-label={t.ladderPage.topTitle}>
                    <p className="rk-label">{pick(HOME_COPY.ladder.playerPodium, locale)}</p>
                    <PlayerPodium accounts={accounts} />
                    <RankBars accounts={accounts} />
                  </section>
                  <RoleLeaders accounts={accounts} />
                </>
              )}
              {tab === "live" && <LiveTiles games={games ?? []} />}
            </div>
          </>
        )}
      </section>
    </main>
  );
}
