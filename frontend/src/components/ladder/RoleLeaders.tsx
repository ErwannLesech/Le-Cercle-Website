import type { CSSProperties, ElementType } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "@/contexts/AppProviders";
import { rankLabel, type RiotAccount } from "@/data/riot";
import { LINEUP_ORDER } from "@/data/teams";
import { cn } from "@/lib/utils";

/*
  Le meilleur compte de chaque poste, sous les podiums : top, jungle, mid, ADC,
  support, de gauche à droite (l'ordre de la ligne de composition). `accounts`
  arrive déjà trié par rang : le premier compte rencontré pour un poste est donc
  le meilleur. Seuls les comptes rattachés à un joueur ont un poste ; un poste
  sans compte classé n'affiche pas de case vide.
*/

export function RoleLeaders({ accounts }: { accounts: RiotAccount[] }) {
  const { t } = useI18n();
  const leaders = LINEUP_ORDER.flatMap((position) => {
    const account = accounts.find((candidate) => candidate.player?.position === position && candidate.tier !== "UNRANKED");
    return account ? [{ position, account }] : [];
  });
  if (leaders.length === 0) return null;

  return (
    <div className="podium-frame mt-6">
      <h2 className="mb-5 font-display text-2xl sm:text-3xl">{t.ladderPage.roleLeadersTitle}</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {leaders.map(({ position, account }) => {
          const player = account.player;
          const rank = rankLabel(account, t.teams.tiers);
          const href = player?.team_slug ? `/equipes/${player.team_slug}?joueur=${encodeURIComponent(player.handle)}` : null;
          const Wrapper = (href ? Link : "div") as ElementType;
          const wrapperProps = href ? { to: href } : {};
          return (
            <li key={position}>
              <Wrapper
                className={cn(
                  "podium-step flex h-full flex-col items-center p-4 text-center transition-transform",
                  href && "hover:-translate-y-0.5",
                )}
                style={player?.team_color ? ({ "--medal": player.team_color } as CSSProperties) : undefined}
                {...wrapperProps}
              >
                <span className="text-[10px] font-semibold uppercase tracking-[.14em] text-muted-foreground">
                  {t.teams.positions[position]}
                </span>
                <span className="relative mt-3 grid size-16 place-items-center overflow-hidden rounded-full border-2 border-[var(--medal,var(--color-border))] bg-secondary">
                  {account.profile_icon_url && (
                    <img src={account.profile_icon_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  )}
                  {account.is_in_game && <span className="player-live" aria-hidden="true" />}
                </span>
                <p className="mt-3 line-clamp-2 font-display text-lg leading-tight">{player?.handle ?? account.display_name}</p>
                <p className="mt-1 text-xs font-semibold tabular-nums text-muted-foreground">
                  {rank ?? t.teams.unranked} · {account.league_points} {t.lp}
                </p>
              </Wrapper>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
