import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { TeamSymbol } from "@/components/ladder/Podiums";
import { useI18n } from "@/contexts/AppProviders";
import type { TeamStanding } from "@/data/riot";

/*
  Onglet « Équipes » du classement (kit : « Onglets Joueurs / Équipes ») : toutes les équipes ayant au moins un joueur
  classé, par LP SoloQ cumulés (les mêmes chiffres que le podium). Les équipes sans joueur classé sont nommées à la fin :
  elles apparaîtront ici dès leurs premiers LP.
*/

export function TeamStandings({ standings }: { standings: TeamStanding[] }) {
  const { t, locale } = useI18n();
  const ranked = standings.filter((team) => team.ranked_player_count > 0);
  const waiting = standings.filter((team) => team.ranked_player_count === 0).map((team) => team.name);

  if (ranked.length === 0) return <p className="notice">{t.ladderPage.podiumEmpty}</p>;

  return (
    <div>
      <ol className="team-rank-list">
        {ranked.map((team, index) => (
          <li key={team.team_id}>
            <Link className="team-rank" to={`/equipes/${team.slug}`} style={team.color ? ({ "--swatch": team.color } as CSSProperties) : undefined}>
              <span className="team-rank-n">{index + 1}</span>
              <TeamSymbol team={team} />
              <span className="team-rank-body">
                <span className="display">{team.name}</span>
                <span className="team-rank-meta">
                  {t.ladderPage.podiumPoints.replace("%s", team.total_league_points.toLocaleString(locale === "fr" ? "fr-FR" : "en-GB"))}
                  {" · "}
                  {team.ranked_player_count === 1 ? t.teams.onePlayer : t.teams.playerCount.replace("%s", String(team.ranked_player_count))}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
      {waiting.length > 0 && <p className="team-rank-note">{t.da.ladder.teamsWaiting.replace("%s", waiting.join(", "))}</p>}
    </div>
  );
}
