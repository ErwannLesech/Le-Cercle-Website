import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { ladderSyncStatus, refreshLadder, type SyncStatus } from "@/data/riot";
import { formatRelativeMinutes } from "@/lib/format";
import { cn } from "@/lib/utils";

/*
  Indicateur de fraîcheur + bouton « Actualiser ». La synchronisation automatique
  (toutes les 5 min, RIOT_SYNC_ENABLED) fait vivre ce texte tout seul : la page
  interroge /api/ladder/sync (cf. useSyncStatus, rythme accéléré tant qu'un job
  « ladder » tourne) et relit le classement dès qu'un nouveau passage vient de se
  terminer (cf. Ladder.tsx). Le bouton se désactive et se remplit tant qu'un job
  « ladder » (le sien ou celui de quelqu'un d'autre) est en file ou en cours : pas
  la peine d'en déposer un second avant la fin du premier.

  Le remplissage n'est PAS la vraie progression (`running.done`/`running.total`
  avance par à-coups, souvent en un seul saut instantané) : c'est une barre
  fictive calée sur une durée moyenne (`FILL_DURATION_MS`), qui se fige à 100 %
  tant que le job n'est pas terminé plutôt que de retomber à 0 — le visiteur
  comprend que la synchronisation continue en arrière-plan et qu'il est inutile
  de recliquer.

  `POST /api/ladder/refresh-all` ne fait que déposer le job et répond aussitôt
  (cf. data/riot.ts) : `pending` ne peut donc pas se limiter à la durée de cet
  appel, sinon le bouton reprend son état normal avant même que le job soit
  passé « en cours ». Avec un job qui se termine en quelques centaines de ms
  (peu de comptes, clé de développement), le rythme du polling PARTAGÉ
  (`useSyncStatus`, jusqu'à 4 s) peut en plus ne jamais l'observer « running »
  ou « queued » entre deux passages. `handleClick` interroge donc lui-même
  `/api/ladder/sync` à un rythme rapide, DÉDIÉ à ce clic, et ne relâche
  `pending` que lorsque ce job précis est terminé (ou après un délai de
  sécurité) — indépendamment du hook partagé, plus lent.
*/

const FILL_DURATION_MS = 10_000;
const OWN_POLL_MS = 700;
const OWN_POLL_TIMEOUT_MS = 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function LadderFreshness({ status }: { status: SyncStatus | null }) {
  const { t, locale } = useI18n();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [fillKey, setFillKey] = useState(0);
  const wasBusy = useRef(false);

  const ladderJobs = status?.jobs.filter((job) => job.scope === "ladder") ?? [];
  const running = ladderJobs.find((job) => job.state === "running");
  const queued = ladderJobs.find((job) => job.state === "queued");
  const lastFinished = ladderJobs.find((job) => job.state === "done" && job.finished_at);

  const freshness = running
    ? t.ladderPage.refreshing.replace("%s", String(running.done)).replace("%s", String(running.total))
    : queued
      ? t.ladderPage.refreshQueued
      : lastFinished
        ? t.ladderPage.syncedAgo.replace("%s", formatRelativeMinutes(lastFinished.finished_at, locale) ?? "")
        : t.ladderPage.syncedNever;

  const busy = pending || Boolean(running) || Boolean(queued);

  // Un nouveau passage démarre : on relance la barre depuis 0 (remount du span).
  useEffect(() => {
    if (busy && !wasBusy.current) setFillKey((key) => key + 1);
    wasBusy.current = busy;
  }, [busy]);

  async function handleClick() {
    setError(false);
    setPending(true);
    try {
      const job = await refreshLadder();
      await waitForJob(job.id);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  /** Attend que CE job précis quitte l'état queued/running (poll dédié, cf. note ci-dessus). */
  async function waitForJob(jobId: string) {
    const deadline = Date.now() + OWN_POLL_TIMEOUT_MS;
    while (Date.now() < deadline) {
      let next: SyncStatus;
      try {
        next = await ladderSyncStatus();
      } catch {
        return;
      }
      const job = next.jobs.find((j) => j.id === jobId);
      if (!job || job.state === "done" || job.state === "failed") return;
      await sleep(OWN_POLL_MS);
    }
  }

  return (
    <div className="w-full sm:w-64">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
          {freshness}
        </span>
        <Button variant="outline" size="sm" onClick={handleClick} disabled={busy} className="relative overflow-hidden">
          {busy && (
            <span
              key={fillKey}
              aria-hidden="true"
              className="btn-refresh-fill"
              style={{ animationDuration: `${FILL_DURATION_MS}ms` }}
            />
          )}
          <span className="relative z-10 inline-flex items-center gap-2">
            <RefreshCw className={cn("size-4", busy && "animate-spin")} aria-hidden="true" />
            {t.ladderPage.refresh}
            {busy && <span className="btn-busy-dots" aria-hidden="true" />}
          </span>
        </Button>
      </div>
      {error && <p className="mt-1 text-right text-xs text-primary">{t.ladderPage.refreshError}</p>}
    </div>
  );
}
