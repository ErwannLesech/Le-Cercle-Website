import { listCreators } from "@/data/creators";
import { usePolled } from "./usePolled";

/** Le statut « En direct » est lu en base (mis à jour par le webhook Twitch) : une relecture par minute suffit. */
const REFRESH_MS = 60_000;

/** Créateurs du site, relus régulièrement pour que le badge « En direct » apparaisse sans recharger la page. */
export function useCreators() {
  const { data, error, loading, reload } = usePolled(listCreators, REFRESH_MS);
  return { creators: data, error, loading, reload };
}
