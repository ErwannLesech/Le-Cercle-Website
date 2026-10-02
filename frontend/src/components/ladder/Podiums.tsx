import { Link } from "react-router-dom";
import { accountName, useAccountTrigger } from "@/components/ladder/useAccountTrigger";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import { rankLabel, type RiotAccount, type TeamStanding } from "@/data/riot";
import { initialsOf } from "@/lib/format";
import { barWidth, ladderScore } from "@/lib/ladderScore";
import { greekLetterOf } from "@/lib/teamStyle";

/*
  Les podiums de la DA (kit : `.teampod` pour l'équipe n°1 de l'accueil, `.podium` pour les trois premiers joueurs ou
  les trois premières équipes, barres pour les places suivantes), partagés par l'accueil et la page Classement. Chaque pod ouvre la fiche du joueur quand le compte appartient à un joueur public
  (rattaché à une équipe) — la règle du classement avant la refonte (jamais de fiche pour la communauté).
*/

/** Emblème de l'équipe : lettre grecque, à défaut logo, à défaut initiales. */
function TeamSymbol({ team }: { team: Pick<TeamStanding, "name" | "logo_url"> }) {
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

export { TeamSymbol };

/** L'équipe n°1 (LP SoloQ cumulés), en grand. */
export function TeamPod({ team }: { team: TeamStanding }) {
  const { locale } = useI18n();
  return (
    <Link className="teampod" to={`/equipes/${team.slug}`}>
      <span className="big" aria-hidden="true">
        1
      </span>
      <TeamSymbol team={team} />
      <span className="name">{team.name}</span>
      <small>
        <span className="count" data-to={team.total_league_points}>
          {team.total_league_points}
        </span>{" "}
        {pick(HOME_COPY.ladder.cumulated, locale)}
      </small>
    </Link>
  );
}

/** Les trois premiers joueurs : le 1er au centre, le 2e à gauche, le 3e à droite. */
export function PlayerPodium({ accounts }: { accounts: RiotAccount[] }) {
  const { t, locale } = useI18n();
  const props = useAccountTrigger();
  const top = accounts.slice(0, 3);
  const order = [1, 0, 2];
  return (
    <div className="podium">
      {order.map((index) => {
        const account = top[index];
        if (!account) return null;
        const place = index + 1;
        const rank = rankLabel(account, t.teams.tiers);
        return (
          <div key={account.id} className={`pod p${place}`} {...props(account)}>
            <img className="blot" src="/img/blot_soft.webp" alt="" style={{ opacity: [1, 0.7, 0.45][index] }} />
            <span className="num" aria-hidden="true">
              {place}
            </span>
            {place === 1 && <span className="tag">{pick(HOME_COPY.ladder.leader, locale)}</span>}
            <span className="name">
              {accountName(account)}
              {account.is_in_game && <span className="live-dot" title={t.teams.inGame} />}
            </span>
            <span className="meta">
              {rank ? (
                <>
                  {rank} ·{" "}
                  <b className="count" data-to={account.league_points}>
                    {account.league_points}
                  </b>{" "}
                  <b>{t.lp}</b>
                </>
              ) : (
                t.teams.unranked
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Les trois premières équipes (LP SoloQ cumulés) : la 1re au centre, la 2e à gauche, la 3e à droite. */
export function TeamPodium({ standings }: { standings: TeamStanding[] }) {
  const { t, locale } = useI18n();
  const top = standings.filter((team) => team.ranked_player_count > 0).slice(0, 3);
  const order = [1, 0, 2];
  if (top.length === 0) return <p className="notice">{t.ladderPage.podiumEmpty}</p>;
  return (
    <div className="podium">
      {order.map((index) => {
        const team = top[index];
        if (!team) return null;
        const place = index + 1;
        return (
          <Link key={team.team_id} to={`/equipes/${team.slug}`} className={`pod p${place}`}>
            <img className="blot" src="/img/blot_soft.webp" alt="" style={{ opacity: [1, 0.7, 0.45][index] }} />
            <TeamSymbol team={team} />
            <span className="num" aria-hidden="true">
              {place}
            </span>
            {place === 1 && <span className="tag">{pick(HOME_COPY.ladder.leader, locale)}</span>}
            <span className="name">{team.name}</span>
            <span className="meta">
              <b className="count" data-to={team.total_league_points}>
                {team.total_league_points}
              </b>{" "}
              {pick(HOME_COPY.ladder.cumulated, locale)}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

/** Les places suivant le podium des joueurs (par défaut de la 4e à la 8e), en barres proportionnelles au score. */
export function RankBars({ accounts, from = 3, count = 5 }: { accounts: RiotAccount[]; from?: number; count?: number }) {
  const { t } = useI18n();
  const props = useAccountTrigger();
  const bars = accounts.slice(from, from + count);
  const topScore = accounts[0] ? ladderScore(accounts[0]) : 0;
  if (bars.length === 0) return null;
  return (
    <div className="bars">
      {bars.map((account, index) => {
        const rank = rankLabel(account, t.teams.tiers);
        return (
          <div key={account.id} className="bar" {...props(account)}>
            <span className="r">{from + index + 1}</span>
            <span className="n">
              {accountName(account)}
              <small>{rank ?? t.teams.unranked}</small>
            </span>
            <span className="track" aria-hidden="true">
              <span className="fill" style={{ width: barWidth(ladderScore(account), topScore) }} />
            </span>
            <span className="lp">
              <span className="count" data-to={account.league_points}>
                {account.league_points}
              </span>{" "}
              {t.lp}
            </span>
          </div>
        );
      })}
    </div>
  );
}
