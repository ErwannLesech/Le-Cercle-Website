import type { CSSProperties, ElementType } from "react";
import { CertifiedBadge } from "@/components/teams/CertifiedBadge";
import { Link } from "react-router-dom";
import { Crown } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { rankLabel, type RiotAccount } from "@/data/riot";
import { cn } from "@/lib/utils";

/*
  Les joueurs en tête du classement — même traitement « podium » que les équipes
  (cadre unique, escalier des 3 premiers, liste compacte des places 4 à 8), pour
  que les deux blocs se répondent à égalité sur la page. Cliquable vers la fiche
  du joueur quand on en connaît une (compte rattaché à un joueur de la structure).
*/

const ORDER: Record<number, string> = { 1: "md:order-2", 2: "md:order-1 md:mt-5", 3: "md:order-3 md:mt-5" };
const COMPACT_COUNT = 5;

export function TopPlayers({ accounts }: { accounts: RiotAccount[] }) {
  const { t } = useI18n();
  const top = accounts.slice(0, 3);
  const rest = accounts.slice(3, 3 + COMPACT_COUNT);
  if (top.length === 0) return null;

  return (
    <div className="podium-frame">
      <h2 className="mb-5 flex items-center gap-2 font-display text-2xl sm:text-3xl">
        <Crown className="size-6 text-[var(--color-accent-gold)]" aria-hidden="true" />
        {t.ladderPage.topTitle}
      </h2>

      <div className="grid gap-2.5 sm:grid-cols-3 sm:items-start sm:gap-3">
        {top.map((account, index) => {
          const place = index + 1;
          const player = account.player;
          const rank = rankLabel(account, t.teams.tiers);
          const style = player?.team_color ? ({ "--medal": player.team_color } as CSSProperties) : undefined;
          const href = player?.team_slug ? `/equipes/${player.team_slug}?joueur=${encodeURIComponent(player.handle)}` : null;
          const Wrapper = (href ? Link : "div") as ElementType;
          const wrapperProps = href ? { to: href } : {};
          return (
            <Wrapper
              key={account.id}
              data-place={place}
              className={cn(
                "podium-step block p-4 transition-transform",
                href && "cursor-pointer hover:-translate-y-0.5",
                ORDER[place],
              )}
              style={style}
              {...wrapperProps}
            >
              <div className="flex items-start justify-between gap-3">
                <span className="podium-medal font-display text-2xl leading-none" aria-hidden="true">
                  {place}
                </span>
                {account.emblem_url && (
                  <img src={account.emblem_url} alt="" className="size-7" loading="lazy" referrerPolicy="no-referrer" />
                )}
              </div>
              <div className="mt-3 flex items-center gap-2.5">
                <span className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-secondary">
                  {account.profile_icon_url && (
                    <img src={account.profile_icon_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                  )}
                  {account.is_in_game && <span className="player-live" aria-hidden="true" />}
                </span>
                <p className="line-clamp-2 font-display text-lg leading-tight sm:text-xl">
                  {player?.handle ?? account.display_name}
                  {player?.is_approved && <CertifiedBadge className="ml-1.5" />}
                </p>
              </div>
              <p className="mt-2 truncate text-xs font-semibold tabular-nums text-muted-foreground">
                {rank ?? t.teams.unranked} · {account.league_points} {t.lp}
              </p>
            </Wrapper>
          );
        })}
      </div>

      {rest.length > 0 && (
        <ol className="mt-4">
          {rest.map((account, index) => {
            const rank = rankLabel(account, t.teams.tiers);
            const player = account.player;
            const href = player?.team_slug ? `/equipes/${player.team_slug}?joueur=${encodeURIComponent(player.handle)}` : null;
            const Row = (href ? Link : "div") as ElementType;
            const rowProps = href ? { to: href } : {};
            return (
              <li key={account.id}>
                <Row className={cn("mini-rank-row", href && "cursor-pointer hover:text-primary")} {...rowProps}>
                  <span className="w-5 shrink-0 text-right font-display text-sm text-muted-foreground">{index + 4}</span>
                  <span className="relative grid size-7 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-secondary">
                    {account.profile_icon_url && (
                      <img src={account.profile_icon_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    )}
                    {account.is_in_game && <span className="player-live" aria-hidden="true" />}
                  </span>
                  <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium">
                    <span className="truncate">{player?.handle ?? account.display_name}</span>
                    {player?.is_approved && <CertifiedBadge />}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {rank ?? t.teams.unranked} · {account.league_points} {t.lp}
                  </span>
                </Row>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
