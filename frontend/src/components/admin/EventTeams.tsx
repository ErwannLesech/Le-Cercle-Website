import { useMemo } from "react";
import { ImageField } from "@/components/admin/ImageField";
import { TeamMark } from "@/components/teams/TeamMark";
import { listTeams } from "@/data/teams";
import { useAsync } from "@/hooks/useAsync";
import type { StageForm } from "@/components/admin/StageEditor";

/** Logo saisi pour une équipe de l'événement (chaîne vide = pas de logo). */
export type ParticipantForm = { name: string; logo_url: string };

/** Équipes citées dans les matchs et les classements saisis, sans doublon (casse indifférente), dans l'ordre d'apparition. */
function teamNamesOf(stages: StageForm[], participants: ParticipantForm[]): string[] {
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
  for (const participant of participants) add(participant.name);
  return [...names.values()];
}

/**
 * Logos des équipes de la compétition. Une équipe du Cercle est reconnue à son nom (sans tenir compte de la
 * casse) : son logo et sa fiche sont repris tout seuls, rien à saisir. Une équipe externe n'existe nulle part
 * ailleurs : son logo se saisit ici, pour cet événement seulement.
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
  const names = teamNamesOf(stages, participants);
  if (names.length === 0) return null;

  const logoOf = (name: string) => participants.find((p) => p.name.toLowerCase() === name.toLowerCase())?.logo_url ?? "";
  const setLogo = (name: string, logo_url: string) => {
    const others = participants.filter((p) => p.name.toLowerCase() !== name.toLowerCase());
    // Sans logo, pas d'entrée : l'équipe retombe sur son logo du Cercle, ou sur ses initiales.
    onChange(logo_url ? [...others, { name, logo_url }] : others);
  };

  return (
    <section className="border border-border p-4 sm:p-5" aria-labelledby="event-teams-title">
      <h3 id="event-teams-title" className="font-display text-2xl">
        Équipes et logos
      </h3>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
        Les équipes du Cercle sont reconnues d’après leur nom (même orthographe que sur la page Équipes) : leur logo et leur
        fiche sont repris tout seuls. Pour une équipe externe, ajoute son logo ici ; sans logo, ses initiales s’affichent.
      </p>
      <ul className="mt-4 grid gap-4 md:grid-cols-2">
        {names.map((name, index) => {
          const team = internal.get(name.toLowerCase());
          const custom = logoOf(name);
          return (
            <li key={name.toLowerCase()} className="space-y-3 border border-border p-3">
              <div className="flex items-center gap-3">
                <TeamMark team={{ name, logo_url: custom || team?.logo_url || null, color: null }} className="is-compact" />
                <div className="min-w-0">
                  <p className="truncate font-medium">{name}</p>
                  <p className="text-xs text-muted-foreground">
                    {team ? "Équipe du Cercle : logo et fiche repris automatiquement" : teams.loading ? "…" : "Équipe externe"}
                  </p>
                </div>
              </div>
              {(!team || custom) && (
                <ImageField
                  id={`team-logo-${index}`}
                  label={team ? "Logo propre à cet événement" : "Logo"}
                  hint="Posé sur une plaque sombre (de préférence un logo blanc à fond transparent)."
                  value={custom}
                  onChange={(value) => setLogo(name, value)}
                  previewAlt={`Logo de ${name}`}
                  previewClassName="size-16 object-contain bg-[var(--color-team-logo-plate)] p-2"
                  guide={false}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
