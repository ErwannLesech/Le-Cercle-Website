import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { LOGO_INK, LOGO_WHITE } from "@/components/brand/Logo";
import { useI18n } from "@/contexts/AppProviders";
import type { Team } from "@/data/teams";
import { greekLetterOf, inkOn } from "@/lib/teamStyle";
import { divisionOf, playerCount } from "@/lib/teamFacts";

/*
  Bannière d'équipe (kit : « Équipes et bannières »). Autant de bannières que d'équipes, plus « Ta future équipe ».
    - couleur du tissu : la couleur de l'équipe (champ admin), sinon l'encre ;
    - couleur du texte : calculée d'après la luminance du fond (inkOn) ;
    - logo : celui de l'équipe ; sans logo, la lettre grecque de son nom (décision du 2026-09-23), à défaut le logo du Cercle ;
    - pastille : la division de l'équipe (champ saisi en administration) ; nombre de joueurs : cf. lib/teamFacts.ts.
  Pas de tige : seule la barre du haut porte la bannière, et elle prend la couleur de l'équipe (légèrement contrastée)
  au survol. Toute la bannière mène à la fiche complète de l'équipe.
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
  const division = divisionOf(team);
  const count = playerCount(team);
  const lightInk = team.color ? inkOn(team.color) !== "#14110f" : true; // sans couleur, le tissu est sombre
  return (
    <>
      <span className="bar" />
      <span className="cloth">
        <BannerMark team={team} lightInk={lightInk} />
        <span className="nm">{team.name}</span>
        {division && <span className="st">{division}</span>}
        <span className="cnt">{count === 1 ? t.teams.onePlayer : t.teams.playerCount.replace("%s", String(count))}</span>
      </span>
    </>
  );
}

/** Bannière-lien : mène à la fiche complète de l'équipe. */
export function TeamBanner({ team }: { team: Team }) {
  return (
    <Link to={`/equipes/${team.slug}`} className="bn" aria-label={team.name} style={bannerVars(team.color)}>
      <Cloth team={team} />
    </Link>
  );
}

/** « Ta future équipe » : la bannière vide qui mène au recrutement. */
export function JoinBanner() {
  const { t } = useI18n();
  return (
    <Link to="/recrutement" className="bn join">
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
