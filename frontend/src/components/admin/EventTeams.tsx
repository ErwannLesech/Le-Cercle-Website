import { useMemo } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { inputClass } from "@/components/admin/Field";
import { ImageField } from "@/components/admin/ImageField";
import { TeamMark } from "@/components/teams/TeamMark";
import { Button } from "@/components/ui/button";
import { listTeams } from "@/data/teams";
import { useAsync } from "@/hooks/useAsync";
import { cn } from "@/lib/utils";
import type { StageForm } from "@/components/admin/StageEditor";

/** Équipe inscrite à la compétition (logo vide = pas de logo propre). */
export type ParticipantForm = { name: string; logo_url: string };

/** Identifiant de la liste de suggestions « équipes inscrites » : les noms des matchs et du générateur la reprennent. */
export const ROSTER_LIST_ID = "event-roster";
const CERCLE_LIST_ID = "cercle-teams";

/** Équipes citées dans les matchs et les classements saisis, sans doublon (casse indifférente), dans l'ordre d'apparition. */
function namesInStages(stages: StageForm[]): string[] {
  const names = new Map<string, string>();
  const add = (name: string | null | undefined) => {
    const clean = name?.trim();
    if (clean && !names.has(clean.toLowerCase())) names.set(clean.toLowerCase(), clean);
  };
  for (const stage of stages) {
    for (const match of stage.matches) {
      add(match.a_name);
      add(match.b_name);
    }
    for (const row of stage.standings) add(row.name);
  }
  return [...names.values()];
}

/**
 * Équipes inscrites à la compétition, dans l'ordre des têtes de série. C'est la liste de référence : le générateur
 * de tableau la reprend, et les noms d'équipes des matchs se complètent à partir d'elle (plus de faute de frappe).
 * Une équipe du Cercle est reconnue à son nom (casse indifférente) : son logo, sa couleur et sa fiche sont repris
 * tout seuls. Une équipe externe n'existe nulle part ailleurs : son logo se saisit ici, pour cet événement seulement.
 */
export function EventTeams({
  stages,
  participants,
  onChange,
}: {
  stages: StageForm[];
  participants: ParticipantForm[];
  onChange: (participants: ParticipantForm[]) => void;
}) {
  const teams = useAsync(() => listTeams(), []);
  const internal = useMemo(() => new Map((teams.data ?? []).map((team) => [team.name.toLowerCase(), team])), [teams.data]);
  const listed = new Set(participants.map((p) => p.name.trim().toLowerCase()).filter(Boolean));
  const missing = namesInStages(stages).filter((name) => !listed.has(name.toLowerCase()));

  const patch = (index: number, change: Partial<ParticipantForm>) =>
    onChange(participants.map((p, i) => (i === index ? { ...p, ...change } : p)));
  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= participants.length) return;
    const copy = [...participants];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    onChange(copy);
  };

  return (
    <section className="border border-border p-4 sm:p-5" aria-labelledby="event-teams-title">
      <h3 id="event-teams-title" className="font-display text-2xl">
        Équipes inscrites
      </h3>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
        La liste de référence de la compétition, de la tête de série n° 1 à la dernière. Elle sert à générer les tableaux et
        propose les noms quand tu saisis les matchs. Une équipe du Cercle se choisit dans la liste (même orthographe que sur
        la page Équipes) : logo, couleur et fiche sont repris tout seuls. Pour une équipe externe, ajoute son logo ; sans
        logo, ses initiales s’affichent.
      </p>

      {/* Suggestions : les équipes du Cercle pour cette liste, les équipes inscrites pour les noms de matchs. */}
      <datalist id={CERCLE_LIST_ID}>
        {(teams.data ?? []).map((team) => (
          <option key={team.id} value={team.name} />
        ))}
      </datalist>
      <datalist id={ROSTER_LIST_ID}>
        {participants
          .map((p) => p.name.trim())
          .filter(Boolean)
          .map((name) => (
            <option key={name} value={name} />
          ))}
      </datalist>

      <ul className="mt-4 grid gap-3">
        {participants.map((participant, index) => {
          const name = participant.name.trim();
          const team = internal.get(name.toLowerCase());
          const duplicate = name !== "" && participants.findIndex((p) => p.name.trim().toLowerCase() === name.toLowerCase()) !== index;
          return (
            <li key={index} className="space-y-3 border border-border p-3">
              <div className="flex items-center gap-3">
                <span className="w-6 shrink-0 text-center font-display text-lg tabular-nums text-muted-foreground" aria-hidden="true">
                  {index + 1}
                </span>
                {name ? (
                  <TeamMark
                    team={{ name, logo_url: participant.logo_url.trim() || team?.logo_url || null, color: team?.color ?? null }}
                    className="is-compact"
                  />
                ) : (
                  <span aria-hidden="true" className="size-12 shrink-0 rounded-full border border-dashed border-border" />
                )}
                <div className="min-w-0 flex-1">
                  <input
                    aria-label={`Nom de l’équipe ${index + 1}`}
                    list={CERCLE_LIST_ID}
                    value={participant.name}
                    maxLength={80}
                    placeholder="Nom de l’équipe"
                    autoFocus={name === "" && index === participants.length - 1 && participants.length > 1}
                    onChange={(e) => patch(index, { name: e.target.value })}
                    aria-invalid={duplicate || undefined}
                    className={cn(inputClass, "h-9")}
                  />
                  <p className={cn("mt-1 text-xs", duplicate ? "text-primary" : "text-muted-foreground")}>
                    {duplicate
                      ? "Déjà dans la liste."
                      : !name
                        ? ""
                        : team
                          ? "Équipe du Cercle : logo, couleur et fiche repris automatiquement"
                          : teams.loading
                            ? "…"
                            : "Équipe externe"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center">
                  <Button type="button" variant="ghost" size="icon" aria-label={`Monter l’équipe ${index + 1}`} disabled={index === 0} onClick={() => move(index, -1)}>
                    <ArrowUp />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Descendre l’équipe ${index + 1}`}
                    disabled={index === participants.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Retirer l’équipe ${index + 1}`}
                    onClick={() => onChange(participants.filter((_, i) => i !== index))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
              {name && (!team || participant.logo_url) && (
                <ImageField
                  id={`team-logo-${index}`}
                  label={team ? "Logo propre à cet événement" : "Logo"}
                  hint="Posé sur une plaque sombre (de préférence un logo blanc à fond transparent)."
                  value={participant.logo_url}
                  onChange={(value) => patch(index, { logo_url: value })}
                  previewAlt={`Logo de ${name}`}
                  previewClassName="size-16 object-contain bg-[var(--color-team-logo-plate)] p-2"
                  guide={false}
                />
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" disabled={participants.length >= 64} onClick={() => onChange([...participants, { name: "", logo_url: "" }])}>
          <Plus />
          Ajouter une équipe
        </Button>
        {missing.length > 0 && (
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">
              {missing.length} équipe{missing.length > 1 ? "s" : ""} utilisée{missing.length > 1 ? "s" : ""} dans les matchs mais absente
              {missing.length > 1 ? "s" : ""} de la liste : {missing.join(", ")}.{" "}
              <button
                type="button"
                className="underline underline-offset-2 hover:text-primary"
                onClick={() => onChange([...participants.filter((p) => p.name.trim()), ...missing.map((name) => ({ name, logo_url: "" }))])}
              >
                Les ajouter
              </button>
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
