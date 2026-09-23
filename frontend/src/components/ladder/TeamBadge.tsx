import type { CSSProperties, MouseEvent } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

/** Badge d'équipe (couleur d'équipe) : renvoie vers sa fiche, indépendamment du reste de la ligne. */
export function TeamBadge({
  slug,
  name,
  color,
  className,
}: {
  slug: string;
  name: string;
  color: string | null;
  className?: string;
}) {
  const style = color ? ({ "--team-color": color } as CSSProperties) : undefined;
  return (
    <Link
      to={`/equipes/${slug}`}
      className={cn("team-badge", className)}
      style={style}
      onClick={(event: MouseEvent) => event.stopPropagation()}
    >
      {name}
    </Link>
  );
}
