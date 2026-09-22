import { useEffect, useState } from "react";
import { getHighlights, listEvents } from "@/data/events";
import { usePolled } from "./usePolled";

/** Un événement peut commencer ou finir pendant qu'on lit la page : relecture chaque minute. */
const REFRESH_MS = 60_000;
/** Plus que ça d'événements publiés : on ne montre pas le reste (ordre de grandeur : 50 à 200 / an). */
const ALL_EVENTS_LIMIT = 200;

/** Tous les événements publiés (page Événements), du plus récent au plus ancien. */
export function useEvents() {
  const { data, error, loading, reload } = usePolled(() => listEvents({ limit: ALL_EVENTS_LIMIT }), REFRESH_MS);
  return { events: data?.items ?? null, error, loading, reload };
}

/** Ce que l'accueil met en avant : les événements en cours, puis les prochains à venir (à défaut, les derniers terminés). */
export function useHighlights() {
  const { data, error, loading, reload } = usePolled(getHighlights, REFRESH_MS);
  return { ongoing: data?.ongoing ?? [], upcoming: data?.upcoming ?? [], recent: data?.recent ?? [], ready: data !== null, error, loading, reload };
}

/** Horloge pour les comptes à rebours : se met à jour toutes les `everyMs` millisecondes. */
export function useNow(everyMs = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return now;
}
