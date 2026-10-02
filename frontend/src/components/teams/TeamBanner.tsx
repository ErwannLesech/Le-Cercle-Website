import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { LOGO_INK, LOGO_WHITE } from "@/components/brand/Logo";
import { useI18n } from "@/contexts/AppProviders";
import type { Team } from "@/data/teams";
import { greekLetterOf, inkOn } from "@/lib/teamStyle";
import { playerCount, teamStatus } from "@/lib/teamStatus";
import { cn } from "@/lib/utils";

/*
  Bannière d'équipe (kit : « Équipes et bannières »). Autant de bannières que d'équipes, plus « Ta future équipe ».
    - couleur du tissu : la couleur de l'équipe (champ admin), sinon l'encre ;
    - couleur du texte : calculée d'après la luminance du fond (inkOn) ;
    - logo : celui de l'équipe ; sans logo, la lettre grecque de son nom (décision du 2026-09-23), à défaut le logo du Cercle ;
    - statut et nombre de joueurs : cf. lib/teamStatus.ts.
*/

const bannerVars = (color: string | null): CSSProperties | undefined =>
  color ? ({ "--c": color, "--t": inkOn(color) } as CSSProperties) : undefined;

function BannerMark({ team, lightInk }: { team: Team; lightInk: boolean }) {
  if (team.logo_url) return <img src={team.logo_url} alt="" loading="lazy" referrerPolicy="no-referrer" />;
  const glyph = greekLetterOf(team.name);
  if (glyph)
    return (
      <span className="glyph" aria-hidden="true">
        {glyph}
      </span>
    );
  return <img src={lightInk ? LOGO_WHITE : LOGO_INK} alt="" loading="lazy" />;
}

function Cloth({ team }: { team: Team }) {
  const { t } = useI18n();
  const status = teamStatus(team);
  const count = playerCount(team);
  const lightInk = team.color ? inkOn(team.color) !== "#14110f" : true; // sans couleur, le tissu est sombre
  return (
    <>
      <span className="pole" />
      <span className="bar" />
      <span className="cloth" style={bannerVars(team.color)}>
        <BannerMark team={team} lightInk={lightInk} />
        <span className="nm">{team.name}</span>
        <span className="st">{t.da.teamStatus[status]}</span>
        <span className="cnt">{count === 1 ? t.teams.onePlayer : t.teams.playerCount.replace("%s", String(count))}</span>
      </span>
    </>
  );
}

/** Bannière-lien (accueil) ou bouton qui ouvre l'effectif (page Équipes, `onSelect`). */
export function TeamBanner({
  team,
  onSelect,
  pressed,
}: {
  team: Team;
  onSelect?: () => void;
  pressed?: boolean;
}) {
  const { t } = useI18n();
  const className = cn("bn", teamStatus(team) === "recruiting" && "rec");
  if (onSelect)
    return (
      <button
        type="button"
        className={className}
        aria-pressed={pressed ?? false}
        aria-label={t.da.viewRoster.replace("%s", team.name)}
        onClick={onSelect}
      >
        <Cloth team={team} />
      </button>
    );
  return (
    <Link to={`/equipes/${team.slug}`} className={className} aria-label={team.name}>
      <Cloth team={team} />
    </Link>
  );
}

/** « Ta future équipe » : la bannière vide qui mène au recrutement. */
export function JoinBanner() {
  const { t } = useI18n();
  return (
    <Link to="/recrutement" className="bn join">
      <span className="pole" />
      <span className="bar" />
      <span className="cloth">
        <span className="plus" aria-hidden="true">
          +
        </span>
        <span className="nm">{t.da.futureTeamTitle}</span>
        <span className="cnt">{t.da.futureTeamCopy}</span>
      </span>
    </Link>
  );
}
