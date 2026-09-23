import { getTeam, listPlayers, listTeams } from "@/data/teams";
import { useAsync } from "./useAsync";

/*
  Les équipes et leurs joueurs viennent de la base (rangs Riot compris) : rien
  n'est rafraîchi en boucle ici, contrairement au badge « En direct » des
  créateurs. Un rechargement de page suffit à voir les derniers rangs.
*/

/** Toutes les équipes visibles, avec leur effectif et leur chronologie. */
export function useTeams() {
  const { data, error, loading, reload } = useAsync(listTeams, []);
  return { teams: data, error, loading, reload };
}

/** Une équipe par son adresse (slug). */
export function useTeam(slug: string | undefined) {
  const { data, error, loading, reload } = useAsync(() => getTeam(slug ?? ""), [slug]);
  return { team: data, error, loading, reload };
}

/** Joueurs et staff sans équipe : la page Équipes les présente à part. */
export function usePlayersWithoutTeam() {
  const { data, error, loading } = useAsync(() => listPlayers(true), []);
  return { players: data, error, loading };
}
