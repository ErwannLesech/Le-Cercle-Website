import { useEffect, useRef, useState } from "react";
import { ladderSyncStatus, listLadder, listLiveGames, listTeamStandings, type SyncStatus } from "@/data/riot";
import { useAsync } from "./useAsync";

/*
  Classement SoloQ : lu en base (jamais d'appel Riot au rendu, DAT §3.3). Deux
  rythmes différents cohabitent :
  - le classement et le podium se chargent une fois (comme la page Équipes) et se
    rechargent seulement quand la synchronisation automatique vient de terminer
    (cf. useSyncStatus, interrogé côté page) ;
  - l'onglet « En ce moment » relit le cache toutes les 25 s (aucun appel Riot
    déclenché, le suivi live tourne de son côté) pour suivre une partie en direct.
*/

/** Comme useAsync, mais recharge toutes les `intervalMs` ms plutôt qu'une seule fois. */
function usePolling<T>(load: () => Promise<T>, intervalMs: number) {
  const [state, setState] = useState<{ data: T | null; error: Error | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true,
  });
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let active = true;
    const tick = () => {
      loadRef.current().then(
        (data) => active && setState({ data, error: null, loading: false }),
        (error: unknown) =>
          active &&
          setState((s) => ({
            ...s,
            error: error instanceof Error ? error : new Error(String(error)),
            loading: false,
          })),
      );
    };
    tick();
    const id = setInterval(tick, intervalMs);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [intervalMs]);
  return state;
}

export function useLadder() {
  const { data, error, loading, reload } = useAsync(listLadder, []);
  return { accounts: data, error, loading, reload };
}

export function useTeamStandings() {
  const { data, error, loading, reload } = useAsync(listTeamStandings, []);
  return { standings: data, error, loading, reload };
}

const LIVE_POLL_MS = 25_000;

export function useLiveGames() {
  const { data, error, loading } = usePolling(listLiveGames, LIVE_POLL_MS);
  return { games: data, error, loading };
}

const SYNC_POLL_IDLE_MS = 30_000;
// Une synchronisation « ladder » en cours ou en attente : la barre de progression du
// bouton « Actualiser » a besoin d'un rythme plus serré pour rester lisible.
const SYNC_POLL_BUSY_MS = 4_000;

/**
 * Avancement de la file : ce que l'indicateur de fraîcheur et le bouton « Actualiser »
 * lisent. Rythme adaptatif plutôt qu'un `setInterval` fixe : rapide tant qu'un job
 * « ladder » tourne ou attend (barre de progression), lent sinon.
 */
export function useSyncStatus() {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      ladderSyncStatus().then(
        (next) => {
          if (!active) return;
          setStatus(next);
          setError(null);
          const busy = next.jobs.some(
            (job) => job.scope === "ladder" && (job.state === "running" || job.state === "queued"),
          );
          timer = setTimeout(tick, busy ? SYNC_POLL_BUSY_MS : SYNC_POLL_IDLE_MS);
        },
        (err: unknown) => {
          if (!active) return;
          setError(err instanceof Error ? err : new Error(String(err)));
          timer = setTimeout(tick, SYNC_POLL_IDLE_MS);
        },
      );
    };
    tick();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);
  return { status, error };
}
