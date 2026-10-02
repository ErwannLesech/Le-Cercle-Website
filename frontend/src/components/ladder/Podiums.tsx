import { Link } from "react-router-dom";
import { accountName, useAccountTrigger } from "@/components/ladder/useAccountTrigger";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import { rankLabel, type RiotAccount, type TeamStanding } from "@/data/riot";
import { initialsOf } from "@/lib/format";
import { greekLetterOf } from "@/lib/teamStyle";

/*
  Les podiums de la DA (kit : `.teampod` pour l'équipe n°1, `.podium` pour les trois premiers joueurs), partagés par
  l'accueil et la page Classement. Chaque pod ouvre la fiche du joueur quand le compte appartient à un joueur public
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
