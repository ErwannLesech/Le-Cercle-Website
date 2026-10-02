import { STAFF_POSITIONS, lineup, type Team } from "@/data/teams";

/*
  Statut d'une équipe : Active / En formation / Recrute (bannières du kit d'Aton et filtres de la page Équipes).

  Décision développeur du 2026-10-01, à valider avec le client : AUCUN champ « statut » n'existe en base (le back-end
  reste inchangé pour la refonte graphique) ; le statut est donc DÉDUIT de la composition, à un seul endroit — ici.
  Le kit prévoit « champ facultatif, avec repli » : le jour où un champ `teams.status` existe, on le lit en premier
  et cette fonction ne sert plus que de repli.
    - les cinq postes de la Faille (top → support) sont tenus      → Active
    - 3 ou 4 postes tenus                                          → En formation
    - 2 postes tenus ou moins                                      → Recrute
*/

export const TEAM_STATUSES = ["active", "forming", "recruiting"] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];

/** Nombre de postes tenus à partir duquel une équipe est « en formation » (en dessous : elle recrute). */
const FORMING_FROM = 3;

/** Postes de la ligne de composition occupés par un titulaire. */
export function filledSeats(team: Pick<Team, "players">): number {
  return lineup(team.players).slots.filter((slot) => slot.players.length > 0).length;
}

export function teamStatus(team: Pick<Team, "players">): TeamStatus {
  const filled = filledSeats(team);
  if (filled >= 5) return "active";
  return filled >= FORMING_FROM ? "forming" : "recruiting";
}

/** Joueurs d'une équipe, staff exclu (coach, manager, analyste…) : le chiffre des bannières. */
export const playerCount = (team: Pick<Team, "players">): number =>
  team.players.filter((player) => !STAFF_POSITIONS.includes(player.position as never)).length;
