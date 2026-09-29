import { useEffect, useRef, useState } from "react";
import { BrushUnderline } from "@/components/ink/Ink";
import { LadderFreshness } from "@/components/ladder/LadderFreshness";
import { LadderTable } from "@/components/ladder/LadderTable";
import { LiveTiles } from "@/components/ladder/LiveTiles";
import { RoleLeaders } from "@/components/ladder/RoleLeaders";
import { TeamPodium } from "@/components/ladder/TeamPodium";
import { TopPlayers } from "@/components/ladder/TopPlayers";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { useLadder, useLiveGames, useSyncStatus, useTeamStandings } from "@/hooks/useLadder";
import { usePageMeta } from "@/hooks/usePageMeta";
import { cn } from "@/lib/utils";

type Tab = "ladder" | "podium" | "live";

export function Ladder() {
  const { t } = useI18n();
  usePageMeta(`${t.nav.ladder} — Le Cercle`, t.ladderPage.intro);
  const { accounts, error, loading, reload } = useLadder();
  const { standings, reload: reloadStandings } = useTeamStandings();
  const { games } = useLiveGames();
  const { status } = useSyncStatus();
  const [tab, setTab] = useState<Tab>("ladder");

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

  return (
    <main id="main-content" className="site-container py-16 sm:py-20">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <span className="text-xs font-semibold uppercase tracking-[.18em] text-primary">Le Cercle</span>
          <h1 className="mt-4 font-display text-5xl sm:text-7xl">{t.nav.ladder}</h1>
          <BrushUnderline className="mt-3 h-2 w-28 text-primary" />
          <p className="mt-6 max-w-xl text-muted-foreground">{t.ladderPage.intro}</p>
        </div>
        <LadderFreshness status={status} />
      </header>

      <div className="mt-12" aria-busy={loading}>
        {loading && (
          <div className="h-40 animate-pulse border border-border bg-secondary" role="status" aria-label={t.loading} />
        )}

        {error && (
          <div role="alert" className="border border-border p-8 text-center">
            <p>{t.ladderPage.error}</p>
            <Button variant="outline" className="mt-4" onClick={reload}>
              {t.ladderPage.retry}
            </Button>
          </div>
        )}

        {accounts && accounts.length === 0 && (
          <p className="border border-border p-10 text-center text-muted-foreground">{t.ladderPage.empty}</p>
        )}

        {accounts && accounts.length > 0 && (
          <>
            <div role="tablist" aria-label={t.nav.ladder} className="flex gap-1 border-b border-border">
              {(["ladder", "podium", "live"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={tab === value}
                  onClick={() => setTab(value)}
                  className={cn(
                    "relative px-4 py-3 text-sm font-semibold",
                    tab === value ? "text-primary" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {value === "ladder" ? t.ladderPage.tabLadder : value === "podium" ? t.ladderPage.tabPodium : t.ladderPage.tabLive}
                  {value === "live" && games && games.length > 0 && (
                    <span className="ml-2 inline-flex size-4 items-center justify-center rounded-full bg-primary text-[10px] text-primary-foreground">
                      {games.length}
                    </span>
                  )}
                  {tab === value && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-primary" aria-hidden="true" />}
                </button>
              ))}
            </div>

            <div className="mt-8">
              {tab === "ladder" && <LadderTable accounts={accounts} onOpenLive={openLive} />}
              {tab === "podium" && (
                <>
                  <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
                    {standings && <TeamPodium standings={standings} />}
                    <TopPlayers accounts={accounts} />
                  </div>
                  <RoleLeaders accounts={accounts} />
                </>
              )}
              {tab === "live" && <LiveTiles games={games ?? []} />}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
