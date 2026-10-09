import { listPlayers, listTeams, type Player, type Team } from "@/data/teams";

/*
  Annuaire des joueurs publics, pour ouvrir une fiche à partir de `?joueur=<pseudo>` (lien partagé, clic depuis
  le classement, l'accueil ou une fiche d'équipe). Deux appels existants, aucun nouvel endpoint :
  `/api/teams` (équipes + effectifs) et `/api/players` (tous les joueurs visibles, dont la communauté sans équipe).
  Gardé en mémoire une minute : plusieurs ouvertures de fiche de suite ne rappellent pas l'API.
*/

export type DirectoryEntry = { player: Player; team: Team | null };

const TTL_MS = 60_000;
let cache: { at: number; promise: Promise<DirectoryEntry[]> } | null = null;

export function loadDirectory(): Promise<DirectoryEntry[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.promise;
  const promise = Promise.all([listTeams(), listPlayers()]).then(([teams, everyone]): DirectoryEntry[] => {
    const inTeam = teams.flatMap((team) => team.players.map((player) => ({ player, team })));
    const placed = new Set(inTeam.map((entry) => entry.player.id));
    return [...inTeam, ...everyone.filter((player) => !placed.has(player.id)).map((player) => ({ player, team: null }))];
  });
  cache = { at: Date.now(), promise };
  // Un échec ne reste pas en cache : la tentative suivante repart d'un appel neuf.
  promise.catch(() => {
    if (cache?.promise === promise) cache = null;
  });
  return promise;
}

/**
 * Retrouve un joueur par son pseudo. Un même pseudo dans deux équipes est improbable, mais `preferredTeam`
 * (l'équipe de la page en cours) départage ; à défaut, la casse est ignorée.
 */
export function findEntry(entries: DirectoryEntry[], handle: string, preferredTeam?: string | null): DirectoryEntry | null {
  const exact = entries.filter((entry) => entry.player.handle === handle);
  const matches = exact.length > 0 ? exact : entries.filter((entry) => entry.player.handle.toLowerCase() === handle.toLowerCase());
  return matches.find((entry) => preferredTeam && entry.team?.slug === preferredTeam) ?? matches[0] ?? null;
}
