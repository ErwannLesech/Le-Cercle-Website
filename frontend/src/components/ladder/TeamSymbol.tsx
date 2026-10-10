import { useState } from "react";
import { initialsOf } from "@/lib/format";
import { greekLetterOf } from "@/lib/teamStyle";
import type { TeamStanding } from "@/data/riot";

/**
 * Emblème de l'équipe : son logo s'il existe (et se charge), à défaut la lettre grecque de son nom, à défaut ses
 * initiales. Le logo (blanc, à fond transparent) repose sur la plaque sombre (`sym-logo`), comme partout ailleurs sur le site.
 */
export function TeamSymbol({ team }: { team: Pick<TeamStanding, "name" | "logo_url"> }) {
  const [failed, setFailed] = useState(false);
  if (team.logo_url && !failed)
    return (
      <span className="sym sym-logo">
        <img src={team.logo_url} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      </span>
    );
  const glyph = greekLetterOf(team.name);
  return <span className="sym">{glyph ?? initialsOf(team.name)}</span>;
}
