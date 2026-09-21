import { useEffect, useState } from "react";
import { listCreators, type Creator } from "@/data/creators";

/** Le statut « En direct » est lu en base (mis à jour par le webhook Twitch) : une relecture par minute suffit. */
const REFRESH_MS = 60_000;

/**
 * Créateurs du site, relus régulièrement pour que le badge « En direct » apparaisse (et
 * disparaisse) sans recharger la page. Cet appel ne lit que notre base, jamais Twitch. Une
 * relecture qui échoue garde les dernières données affichées ; l'erreur ne remonte que
 * tant qu'on n'a rien à montrer. Aucune relecture onglet masqué.
 */
export function useCreators() {
  const [creators, setCreators] = useState<Creator[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const load = () =>
      listCreators().then(
        (data) => {
          if (!active) return;
          setCreators(data);
          setError(null);
        },
        (failure: unknown) => {
          if (active) setError(failure instanceof Error ? failure : new Error(String(failure)));
        },
      );
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [attempt]);

  return {
    creators,
    // Une erreur de relecture ne masque pas des données déjà affichées.
    error: creators ? null : error,
    loading: creators === null && error === null,
    reload: () => {
      setError(null);
      setAttempt((n) => n + 1);
    },
  };
}
