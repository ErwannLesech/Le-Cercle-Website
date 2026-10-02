import { initialsOf } from "@/lib/format";
import { greekLetterOf } from "@/lib/teamStyle";
import type { TeamStanding } from "@/data/riot";

/** Emblème de l'équipe : lettre grecque, à défaut logo, à défaut initiales. */
export function TeamSymbol({ team }: { team: Pick<TeamStanding, "name" | "logo_url"> }) {
  const glyph = greekLetterOf(team.name);
  if (glyph) return <span className="sym">{glyph}</span>;
  if (team.logo_url)
    return (
      <span className="sym">
        <img src={team.logo_url} alt="" referrerPolicy="no-referrer" />
      </span>
    );
  return <span className="sym">{initialsOf(team.name)}</span>;
}
