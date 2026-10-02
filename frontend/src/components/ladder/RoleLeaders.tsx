import { accountName, useAccountTrigger } from "@/components/ladder/useAccountTrigger";
import { useI18n } from "@/contexts/AppProviders";
import { rankLabel, type RiotAccount } from "@/data/riot";
import { LINEUP_ORDER } from "@/data/teams";

/*
  Le meilleur compte de chaque poste, sous les podiums : top, jungle, mid, ADC, support, de gauche à droite (l'ordre
  de la ligne de composition). `accounts` arrive déjà trié par rang : le premier compte rencontré pour un poste est
  donc le meilleur. Seuls les comptes rattachés à un joueur ont un poste ; un poste sans compte classé n'affiche pas
  de case vide.
*/

export function RoleLeaders({ accounts }: { accounts: RiotAccount[] }) {
  const { t } = useI18n();
  const props = useAccountTrigger();
  const leaders = LINEUP_ORDER.flatMap((position) => {
    const account = accounts.find((candidate) => candidate.player?.position === position && candidate.tier !== "UNRANKED");
    return account ? [{ position, account }] : [];
  });
  if (leaders.length === 0) return null;

  return (
    <section className="leaders" aria-labelledby="role-leaders-title">
      <p className="rk-label" id="role-leaders-title">
        {t.ladderPage.roleLeadersTitle}
      </p>
      <ul className="leaders-grid">
        {leaders.map(({ position, account }) => {
          const rank = rankLabel(account, t.teams.tiers);
          return (
            <li key={position}>
              <div className="leader" {...props(account)}>
                <span className="leader-role">{t.teams.positions[position]}</span>
                <span className="av lead-av">
                  {account.profile_icon_url ? (
                    <img src={account.profile_icon_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  ) : (
                    accountName(account)[0]?.toUpperCase()
                  )}
                  {account.is_in_game && <span className="live-dot" title={t.teams.inGame} />}
                </span>
                <span className="leader-name">{accountName(account)}</span>
                <span className="leader-rank">
                  {rank ?? t.teams.unranked} · {account.league_points} {t.lp}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
