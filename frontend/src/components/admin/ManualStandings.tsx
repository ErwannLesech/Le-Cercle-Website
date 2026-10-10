import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { inputClass } from "@/components/admin/Field";
import { Button } from "@/components/ui/button";
import { LEAGUE_GROUP, type GroupStanding, type StageFormat } from "@/data/events";
import { cn } from "@/lib/utils";

/** Une ligne du classement saisi à la main (chiffres en chaînes, comme dans un formulaire). */
export type ManualRow = {
  group_name: string;
  name: string;
  wins: string;
  losses: string;
};

const COUNTS = ["wins", "losses"] as const;
const COUNT_LABEL: Record<(typeof COUNTS)[number], string> = { wins: "V", losses: "D" };

export const emptyManualRow = (group_name: string): ManualRow => ({ group_name, name: "", wins: "", losses: "" });

export const manualRowsFromStandings = (standings: GroupStanding[]): ManualRow[] =>
  standings.flatMap((table) =>
    table.rows.map((row) => ({
      group_name: table.group_name,
      name: row.name,
      wins: String(row.wins),
      losses: String(row.losses),
    })),
  );

/** Lignes du formulaire → classements envoyés à l'API. Les lignes sans nom sont ignorées. */
export function standingsFromManualRows(format: StageFormat, rows: ManualRow[]): GroupStanding[] {
  const tables = new Map<string, GroupStanding>();
  for (const row of rows) {
    const name = row.name.trim();
    if (!name) continue;
    const count = (value: string) => (value.trim() === "" ? 0 : Math.max(0, Math.round(Number(value)) || 0));
    const group = format === "league" ? LEAGUE_GROUP : row.group_name.trim() || LEAGUE_GROUP;
    const table = tables.get(group) ?? { group_name: group, rows: [] };
    table.rows.push({ name, wins: count(row.wins), losses: count(row.losses) });
    tables.set(group, table);
  }
  return [...tables.values()];
}

/**
 * Classement saisi directement, sans les matchs : pratique pour une compétition passée dont on ne
 * veut pas retracer chaque rencontre. Quand il est rempli, il remplace le classement calculé.
 */
export function ManualStandings({
  index,
  format,
  rows,
  onChange,
}: {
  index: number;
  format: StageFormat;
  rows: ManualRow[];
  onChange: (rows: ManualRow[]) => void;
}) {
  const league = format === "league";
  const patch = (position: number, change: Partial<ManualRow>) =>
    onChange(rows.map((row, i) => (i === position ? { ...row, ...change } : row)));
  const move = (position: number, direction: -1 | 1) => {
    const next = [...rows];
    [next[position], next[position + direction]] = [next[position + direction], next[position]];
    onChange(next);
  };
  const lastGroup = rows[rows.length - 1]?.group_name ?? LEAGUE_GROUP;

  return (
    <div className="mt-5 border border-dashed border-border p-4">
      <h4 className="text-xs font-semibold uppercase tracking-[.1em]">Classement saisi à la main</h4>
      <p className="mt-1 text-xs text-muted-foreground">
        Pour une compétition passée : renseigne le classement final sans saisir chaque match. Une fois rempli, il remplace le
        classement calculé (les matchs restent affichés s’il y en a). L’ordre des lignes est le rang : victoires (V) et défaites
        (D) à saisir ; les parties jouées (J) s’en déduisent (V + D).
        {!league && " Une ligne par équipe, avec sa poule."}
      </p>
      {rows.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-sm">
            <thead className="text-[10px] uppercase text-muted-foreground">
              <tr>
                <th scope="col" className="w-8 px-1 py-1 text-left">
                  #
                </th>
                {!league && (
                  <th scope="col" className="w-16 px-1 py-1 text-left">
                    Poule
                  </th>
                )}
                <th scope="col" className="px-1 py-1 text-left">
                  Équipe
                </th>
                {COUNTS.map((key) => (
                  <th key={key} scope="col" className="w-14 px-1 py-1 text-center">
                    {COUNT_LABEL[key]}
                  </th>
                ))}
                <th scope="col" className="w-28 px-1 py-1">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, position) => (
                <tr key={position} className="border-t border-border">
                  <td className="px-1 py-1 font-display tabular-nums text-muted-foreground">{position + 1}</td>
                  {!league && (
                    <td className="px-1 py-1">
                      <input
                        aria-label={`Poule de la ligne ${position + 1}`}
                        value={row.group_name}
                        maxLength={40}
                        onChange={(e) => patch(position, { group_name: e.target.value })}
                        className={cn(inputClass, "h-8 w-full px-2")}
                      />
                    </td>
                  )}
                  <td className="px-1 py-1">
                    <input
                      aria-label={`Équipe de la ligne ${position + 1}`}
                      value={row.name}
                      maxLength={80}
                      onChange={(e) => patch(position, { name: e.target.value })}
                      className={cn(inputClass, "h-8 w-full px-2")}
                    />
                  </td>
                  {COUNTS.map((key) => (
                    <td key={key} className="px-1 py-1">
                      <input
                        aria-label={`${COUNT_LABEL[key]} de la ligne ${position + 1}`}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={row[key]}
                        onChange={(e) => patch(position, { [key]: e.target.value })}
                        className={cn(inputClass, "h-8 w-full px-1 text-center tabular-nums")}
                      />
                    </td>
                  ))}
                  <td className="px-1 py-1">
                    <div className="flex justify-end">
                      <Button type="button" variant="ghost" size="icon" aria-label={`Monter la ligne ${position + 1}`} disabled={position === 0} onClick={() => move(position, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Descendre la ligne ${position + 1}`} disabled={position === rows.length - 1} onClick={() => move(position, 1)}>
                        <ArrowDown />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Supprimer la ligne ${position + 1}`} onClick={() => onChange(rows.filter((_, i) => i !== position))}>
                        <Trash2 />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Button
        type="button"
        variant="outline"
        className="mt-3"
        id={`stage-${index}-add-standing`}
        disabled={rows.length >= 64}
        onClick={() => onChange([...rows, emptyManualRow(league ? LEAGUE_GROUP : lastGroup)])}
      >
        <Plus />
        Ajouter une équipe
      </Button>
    </div>
  );
}
