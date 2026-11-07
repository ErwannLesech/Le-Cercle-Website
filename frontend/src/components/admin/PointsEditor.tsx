import { inputClass } from "@/components/admin/Field";
import type { ManualRow } from "@/components/admin/ManualStandings";
import { Button } from "@/components/ui/button";
import { matchPoints, POINTS_PER_WIN, type Match } from "@/data/events";
import { cn } from "@/lib/utils";

/** Points ajustés à la main pour une équipe (chaîne vide = points calculés), comme dans un formulaire. */
export type PointsForm = { group_name: string; name: string; points: string };

/** `points` : points calculés (ceux de chaque match gagné ou perdu), avant ajustement. */
type Team = { group: string; name: string; wins: number; points: number };

const keyOf = (group: string, name: string) => `${group}\u0000${name.toLowerCase()}`;

/** Vainqueur d'un match d'après ses scores, à défaut celui désigné (forfait) : miroir de `resolve_winner` (backend). */
function winnerOf(match: Match): "a" | "b" | null {
  if (match.a_score !== null && match.b_score !== null && match.a_score !== match.b_score) return match.a_score > match.b_score ? "a" : "b";
  return match.winner;
}

/**
 * Les équipes de la phase (matchs, puis classement saisi à la main) avec leurs victoires et leurs points calculés,
 * dans l'ordre d'apparition. Chaque match rapporte ses points (format libre), sinon POINTS_PER_WIN au vainqueur.
 */
function teamsOf(matches: Match[], standings: ManualRow[]): Team[] {
  const teams = new Map<string, Team>();
  const add = (group: string, name: string | null | undefined) => {
    const clean = name?.trim();
    if (clean && !teams.has(keyOf(group, clean))) teams.set(keyOf(group, clean), { group, name: clean, wins: 0, points: 0 });
    return clean ? teams.get(keyOf(group, clean)) : undefined;
  };
  for (const match of matches) {
    if (match.is_bye) continue;
    const group = match.group_name ?? "";
    const a = add(group, match.a_name);
    const b = add(group, match.b_name);
    const winner = winnerOf(match);
    if (!a || !b || !winner) continue;
    const [won, lost] = winner === "a" ? [a, b] : [b, a];
    const [winPoints, lossPoints] = matchPoints(match);
    won.wins += 1;
    won.points += winPoints;
    lost.points += lossPoints;
  }
  for (const row of standings) {
    const team = add(row.group_name.trim() || "A", row.name);
    if (team && matches.length === 0) {
      team.wins = Math.max(0, Math.round(Number(row.wins)) || 0);
      team.points = team.wins * POINTS_PER_WIN;
    }
  }
  return [...teams.values()];
}

/**
 * Points au classement. Par défaut, une victoire vaut POINTS_PER_WIN point : tant qu'une équipe n'a pas de valeur
 * saisie ici, ses points se calculent tout seuls. Mais les manches ne rapportent pas toujours les mêmes points (un 2-0
 * peut valoir plus qu'un 2-1) : la valeur saisie remplace alors celle calculée, et le classement se réordonne.
 */
export function PointsEditor({
  matches,
  linked = false,
  standings,
  rows,
  onChange,
}: {
  /** Matchs qui comptent pour le classement (ceux de la phase et des phases en format libre rattachées). */
  matches: Match[];
  /** Des phases en format libre comptent pour ce classement. */
  linked?: boolean;
  standings: ManualRow[];
  rows: PointsForm[];
  onChange: (rows: PointsForm[]) => void;
}) {
  const teams = teamsOf(matches, standings);
  if (teams.length === 0) return null;
  const grouped = new Set(teams.map((team) => team.group)).size > 1;
  const valueOf = (team: Team) => rows.find((row) => keyOf(row.group_name, row.name) === keyOf(team.group, team.name))?.points ?? "";
  const setValue = (team: Team, points: string) => {
    const others = rows.filter((row) => keyOf(row.group_name, row.name) !== keyOf(team.group, team.name));
    onChange(points.trim() === "" ? others : [...others, { group_name: team.group, name: team.name, points }]);
  };
  const adjusted = rows.filter((row) => row.points.trim() !== "").length;

  return (
    <div className="mt-5 border border-dashed border-border p-4">
      <h4 className="text-xs font-semibold uppercase tracking-[.1em]">Points au classement</h4>
      <p className="mt-1 text-xs text-muted-foreground">
        Par défaut, une victoire vaut {POINTS_PER_WIN} point. Quand les manches ne rapportent pas les mêmes points, saisis les
        points d’une équipe : la valeur saisie remplace celle calculée (case vide = calcul automatique) et le classement se
        réordonne (points, puis victoires, puis moins de défaites).
        {linked && " Les matchs des phases en format libre rattachées à ce championnat comptent aussi, avec leurs propres points."}
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[360px] border-collapse text-sm">
          <thead className="text-[10px] uppercase text-muted-foreground">
            <tr>
              {grouped && (
                <th scope="col" className="w-16 px-1 py-1 text-left">
                  Poule
                </th>
              )}
              <th scope="col" className="px-1 py-1 text-left">
                Équipe
              </th>
              <th scope="col" className="w-14 px-1 py-1 text-right">
                V
              </th>
              <th scope="col" className="w-28 px-1 py-1 text-right">
                Points
              </th>
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => {
              const value = valueOf(team);
              return (
                <tr key={keyOf(team.group, team.name)} className="border-t border-border">
                  {grouped && <td className="px-1 py-1 text-muted-foreground">{team.group}</td>}
                  <td className="px-1 py-1 font-medium">{team.name}</td>
                  <td className="px-1 py-1 text-right tabular-nums text-muted-foreground">{team.wins}</td>
                  <td className="px-1 py-1">
                    <input
                      aria-label={`Points de ${team.name}`}
                      type="number"
                      inputMode="numeric"
                      min={-9999}
                      max={9999}
                      step={1}
                      value={value}
                      placeholder={String(team.points)}
                      onChange={(e) => setValue(team, e.target.value)}
                      className={cn(inputClass, "ml-auto h-8 w-24 px-2 text-right tabular-nums", value !== "" && "border-primary/60")}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            onChange(teams.map((team) => ({ group_name: team.group, name: team.name, points: valueOf(team) || String(team.points) })))
          }
        >
          Reprendre les points calculés
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={adjusted === 0} onClick={() => onChange([])}>
          Effacer les ajustements
        </Button>
        <p className="text-xs text-muted-foreground">
          « Reprendre » pré-remplit chaque équipe avec ses points calculés, à modifier ensuite ; ils restent figés tant que tu ne les effaces pas.
        </p>
      </div>
    </div>
  );
}
