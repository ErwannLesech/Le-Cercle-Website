import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";
import { accountName, useAccountTrigger } from "@/components/ladder/useAccountTrigger";
import { TeamStandings } from "@/components/ladder/TeamStandings";
import { TeamSymbol } from "@/components/ladder/TeamSymbol";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, pick } from "@/data/about";
import { rankLabel, type RiotAccount, type TeamStanding } from "@/data/riot";
import { initialsOf } from "@/lib/format";
import { barWidth, ladderScore } from "@/lib/ladderScore";
import { inkOn } from "@/lib/teamStyle";

/*
  Les podiums de la DA, partagés par l'accueil et la page Classement : les trois premières équipes (LP SoloQ cumulés)
  et les trois premiers joueurs, chacun sur une carte aux couleurs de sa médaille (or, argent, bronze) avec son visage
  en grand (la photo du joueur, le blason de l'équipe), puis les places suivantes en liste ou en barres. Une carte
  mène à la page de l'équipe, ou ouvre la fiche du joueur quand le compte appartient à un joueur (rattaché à une
  équipe ou membre de la communauté).
*/

/** Joueurs montrés en barres sous le podium, de la 4e place à la 8e. */
const BARS = 5;

/** Médaille posée sur le bord haut de la carte. */
function Medal({ place }: { place: number }) {
  return (
    <span className="medal" aria-hidden="true">
      {place}
    </span>
  );
}

/** Les trois premières équipes. Chaque carte est un lien vers la page de l'équipe, et le dit. */
export function TeamPodium({ standings }: { standings: TeamStanding[] }) {
  const { t, locale } = useI18n();
  const top = standings.filter((team) => team.ranked_player_count > 0).slice(0, 3);
  if (top.length === 0) return <p className="notice">{t.ladderPage.podiumEmpty}</p>;
  return (
    <div className="podium">
      {top.map((team, index) => {
        const place = index + 1;
        const style = team.color ? ({ "--c": team.color, "--t": inkOn(team.color) } as CSSProperties) : undefined;
        return (
          <Link key={team.team_id} to={`/equipes/${team.slug}`} className={`pod p${place}`} style={style}>
            <Medal place={place} />
            <span className="art crest">
              <TeamSymbol team={team} />
            </span>
            <span className="name">{team.name}</span>
            <span className="meta">
              <b className="count" data-to={team.total_league_points}>
                {team.total_league_points}
              </b>{" "}
              {pick(HOME_COPY.ladder.cumulated, locale)}
            </span>
            <span className="go">
              {t.da.ladder.viewTeam}
              <ArrowRight className="size-4" aria-hidden="true" />
            </span>
          </Link>
        );
      })}
    </div>
  );
}

/** Les trois premiers joueurs, avec leur photo (à défaut l'icône de leur compte, puis leurs initiales). */
export function PlayerPodium({ accounts }: { accounts: RiotAccount[] }) {
  const { t } = useI18n();
  const props = useAccountTrigger();
  return (
    <div className="podium">
      {accounts.slice(0, 3).map((account, index) => {
        const place = index + 1;
        const rank = rankLabel(account, t.teams.tiers);
        const trigger = props(account);
        const photo = account.player?.avatar_url ?? account.profile_icon_url;
        return (
          <div key={account.id} className={`pod p${place}`} {...trigger}>
            <Medal place={place} />
            <span className="art">
              {photo ? <img src={photo} alt="" referrerPolicy="no-referrer" /> : initialsOf(accountName(account))}
            </span>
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
            {"role" in trigger && (
              <span className="go">
                {t.da.ladder.viewPlayer}
                <ArrowRight className="size-4" aria-hidden="true" />
              </span>
            )}
          </div>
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

/**
 * Les deux podiums : équipes, puis joueurs. Par défaut l'un sous l'autre, avec les places suivantes (équipes classées
 * avec `detailed`, barres des joueurs sinon). `compact` (accueil) les met côte à côte en petites cartes, sans les
 * places suivantes ; le bloc des équipes n'apparaît alors que s'il y a une équipe à y mettre.
 */
export function RankingPodiums({
  accounts,
  standings,
  detailed = false,
  compact = false,
}: {
  accounts: RiotAccount[];
  standings: TeamStanding[];
  detailed?: boolean;
  compact?: boolean;
}) {
  const { locale } = useI18n();
  const copy = HOME_COPY.ladder;
  const hasTeams = standings.some((team) => team.ranked_player_count > 0);
  const showTeams = detailed || hasTeams;
  const blocks = (
    <>
      {showTeams && (
        <section className="rk-block" aria-label={pick(copy.teamPodium, locale)}>
          <p className="rk-label">
            {pick(copy.teamPodium, locale)}
            <InfoTip>{pick(copy.teamPodiumHelp, locale)}</InfoTip>
          </p>
          <TeamPodium standings={standings} />
          {detailed && <TeamStandings standings={standings} skip={3} />}
        </section>
      )}
      <section className="rk-block" aria-label={pick(copy.playerPodium, locale)}>
        <p className="rk-label">{pick(copy.playerPodium, locale)}</p>
        <PlayerPodium accounts={accounts} />
        {!compact && <RankBars accounts={accounts} from={3} count={BARS} />}
      </section>
    </>
  );
  return compact ? <div className={showTeams ? "rk-split" : "rk-split single"}>{blocks}</div> : blocks;
}
