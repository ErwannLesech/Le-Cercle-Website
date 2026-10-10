import { useState } from "react";
import { initialsOf } from "@/lib/format";
import { greekLetterOf, teamColorVars } from "@/lib/teamStyle";
import { cn } from "@/lib/utils";

/*
  Médaillon d'une équipe. Avec un logo : le logo sur sa plaque sombre. Sans logo :
  la lettre grecque du nom sur la couleur de l'équipe (à défaut de couleur, la
  plaque neutre), ou les initiales si le nom n'est pas une lettre grecque.
*/

export function TeamMark({
  team,
  className,
}: {
  team: { name: string; logo_url: string | null; color: string | null };
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = team.logo_url && !failed ? team.logo_url : null;
  const vars = src ? undefined : teamColorVars(team.color);
  const letter = greekLetterOf(team.name);
  return (
    <span className={cn("team-mark", src && "has-logo", vars && "has-team-color", className)} style={vars}>
      {src ? (
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : letter ? (
        <span className="team-glyph" aria-hidden="true">
          {letter}
        </span>
      ) : (
        <span className="font-display">{initialsOf(team.name)}</span>
      )}
    </span>
  );
}
