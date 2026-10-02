import { STAFF_POSITIONS, type Team } from "@/data/teams";

/*
  Chiffres d'une équipe pour les bannières et l'accueil.

  Le « statut » des bannières du kit (Active / En formation / Recrute) est le champ `division` de l'équipe, saisi en
  administration (décision développeur du 2026-10-02, à la demande d'Erwann) : aucune règle déduite, aucun champ ajouté.
  Une équipe sans division n'affiche simplement pas de pastille.
*/

/** Division à afficher (texte saisi en administration), ou null si elle est vide. */
export const divisionOf = (team: Pick<Team, "division">): string | null => team.division?.trim() || null;

/** Joueurs d'une équipe, staff exclu (coach, manager, analyste…) : le chiffre des bannières. */
export const playerCount = (team: Pick<Team, "players">): number =>
  team.players.filter((player) => !STAFF_POSITIONS.includes(player.position as never)).length;
