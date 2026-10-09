import type { Match, StageFormat } from "@/data/events";

/** Une ligne de classement déduite du bracket ; `place_to` = fin d'une plage partagée. */
export type Placement = { place: number; place_to: number | null; name: string };

const winnerName = (match: Match) => (match.winner === "a" ? match.a_name : match.winner === "b" ? match.b_name : null);
const loserName = (match: Match) => (match.winner === "a" ? match.b_name : match.winner === "b" ? match.a_name : null);

/**
 * Classement final déduit d'un arbre à élimination : le vainqueur de la finale est 1er, son
 * adversaire 2e, puis les équipes éliminées au même tour se partagent une plage de places - les
 * quatre perdants des quarts de finale d'un tableau de 8 sont « 5 à 8 », les deux des demies « 3 à 4 ».
 * En double élimination, chaque tour du loser bracket élimine à son tour (3e = perdant de sa finale).
 *
 * Renvoie `null` si la finale n'est pas jouée (ou pour un format en poules, sans arbre). Un tour
 * dont tous les matchs ne sont pas terminés arrête le calcul : on ne classe que ce qui est acquis.
 */
export function placementsFromBracket(format: StageFormat, matches: Match[]): Placement[] | null {
  if (format === "round_robin" || format === "league") return null;

  const winnersRounds = matches.filter((m) => m.bracket === "winners").map((m) => m.round_no);
  if (winnersRounds.length === 0) return null;
  const lastWinnersRound = Math.max(...winnersRounds);
  const final =
    format === "double_elimination"
      ? matches.find((m) => m.bracket === "final")
      : matches.find((m) => m.bracket === "winners" && m.round_no === lastWinnersRound);
  const champion = final && winnerName(final);
  const runnerUp = final && loserName(final);
  if (!final || !champion || !runnerUp) return null;

  const placements: Placement[] = [
    { place: 1, place_to: null, name: champion },
    { place: 2, place_to: null, name: runnerUp },
  ];

  // Tours dans l'ordre où l'on est éliminé « de plus en plus tôt » : demi-finales puis quarts… ; en
  // double élimination, tours du loser bracket du dernier au premier.
  const bracket = format === "double_elimination" ? "losers" : "winners";
  const rounds = matches.filter((m) => m.bracket === bracket).map((m) => m.round_no);
  const first = 1;
  const last = format === "double_elimination" ? Math.max(0, ...rounds) : lastWinnersRound - 1;

  let cursor = 3;
  for (let round = last; round >= first; round--) {
    const played = matches.filter((m) => m.bracket === bracket && m.round_no === round && !m.is_bye);
    if (played.some((m) => m.winner === null)) break; // tour inachevé : rien de définitif
    const losers = played.map(loserName).filter((name): name is string => name !== null);
    if (losers.length === 0) continue;
    const range = { place: cursor, place_to: losers.length > 1 ? cursor + losers.length - 1 : null };
    for (const name of losers) placements.push({ ...range, name });
    cursor += losers.length;
  }
  return placements;
}
