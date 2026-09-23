import { useState, type ComponentType, type ReactNode } from "react";
import { FaDiscord, FaInstagram, FaTiktok, FaTwitch, FaXTwitter, FaYoutube } from "react-icons/fa6";
import { Globe } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { positionLabel } from "@/components/teams/PlayerMedallion";
import { useI18n } from "@/contexts/AppProviders";
import {
  RANKED_QUEUES,
  queueRankLabel,
  rankFor,
  winRatePercent,
  type RankedEntry,
  type RankedQueue,
  type RiotAccount,
} from "@/data/riot";
import {
  localizedPlayer,
  mainAccount,
  playerSocials,
  signatureChampions,
  type Player,
  type PlayerSocialNetwork,
} from "@/data/teams";
import { formatDate, initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";

/*
  Fiche détaillée d'un joueur, ouverte depuis son médaillon.

  Tout le récit est facultatif (cf. app/models/player.py) : chaque bloc ne
  s'affiche que s'il est rempli, et une fiche vide se contente de l'identité et
  des comptes de jeu — aucun cadre vide, aucun « — » de remplissage.
*/

const SOCIAL_ICON: Record<PlayerSocialNetwork, ComponentType<{ className?: string }>> = {
  twitch: FaTwitch,
  youtube: FaYoutube,
  x: FaXTwitter,
  instagram: FaInstagram,
  tiktok: FaTiktok,
  discord: FaDiscord,
  website: Globe,
};

/** Libellé court d'une file, à côté du rang. Ce sont des noms propres : pas de traduction. */
const QUEUE_LABEL: Record<RankedQueue, string> = { soloq: "SoloQ", flex: "Flex" };

/**
 * Rang sur une file : emblème, palier et LP. Les deux files suivies sont montrées —
 * SoloQ et Flex arrivent dans le même appel Riot, les afficher toutes les deux ne
 * coûte aucune synchronisation de plus (le classement du site, lui, reste SoloQ).
 */
function QueueRank({
  queue,
  entry,
  tierNames,
}: {
  queue: RankedQueue;
  entry: RankedEntry;
  tierNames: Record<string, string>;
}) {
  return (
    <li className="queue-rank" data-queue={queue}>
      {entry.emblem_url && <img src={entry.emblem_url} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      <span>
        <span className="queue-rank-label">{QUEUE_LABEL[queue]}</span>
        <br />
        <b>{queueRankLabel(entry, tierNames)}</b>
        <span className="text-muted-foreground"> · {entry.league_points} LP</span>
      </span>
    </li>
  );
}

/** Les rangs d'un compte, file par file (rien s'il n'est classé nulle part). */
function QueueRanks({ account, className }: { account: RiotAccount; className?: string }) {
  const { t } = useI18n();
  const entries = RANKED_QUEUES.flatMap((queue) => {
    const entry = rankFor(account, queue);
    return entry ? [{ queue, entry }] : [];
  });
  if (entries.length === 0) return null;
  return (
    <ul className={cn("flex flex-wrap items-center gap-2", className)} aria-label={t.teams.rankLabel}>
      {entries.map(({ queue, entry }) => (
        <QueueRank key={queue} queue={queue} entry={entry} tierNames={t.teams.tiers} />
      ))}
    </ul>
  );
}

/** Titre d'un bloc du panneau (petites capitales + filet). */
function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <div className="flex items-center gap-3">
        <h3 className="text-[10px] font-semibold uppercase tracking-[.16em] text-muted-foreground">{title}</h3>
        <span className="h-px flex-1 bg-border" />
      </div>
      <div className="mt-2.5">{children}</div>
    </section>
  );
}

function ChampionChip({ label, iconUrl }: { label: string; iconUrl: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <li className="champion-chip">
      {iconUrl && !failed ? (
        <img src={iconUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : null}
      <span>{label}</span>
    </li>
  );
}

/** Un compte de jeu : rang, bilan, champions récents. */
function AccountRow({ account }: { account: RiotAccount }) {
  const { t } = useI18n();
  // Le bilan affiché est celui de la SoloQ quand on l'a ; à défaut, le cache du compte.
  const soloq = rankFor(account, "soloq");
  const record = soloq ?? account;
  const winrate = winRatePercent(record);
  return (
    <li className="account-row">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{account.riot_id}</p>
          {account.ranks.length === 0 && <p className="text-xs text-muted-foreground">{t.teams.unranked}</p>}
        </div>
        {account.is_in_game && <span className="status-chip status-open shrink-0">{t.teams.inGame}</span>}
      </div>
      <QueueRanks account={account} className="mt-2.5" />
      {record.games > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">{t.teams.recordLabel}</dt>
            <dd className="tabular-nums">
              {record.wins} / {record.losses}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">{t.teams.winrateLabel}</dt>
            <dd className="tabular-nums">{winrate === null ? "—" : `${winrate} %`}</dd>
          </div>
        </dl>
      )}
      {account.recent_champions.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={t.teams.recentChampions}>
          {account.recent_champions.map((champion) => (
            <ChampionChip key={champion.id} label={champion.name ?? String(champion.id)} iconUrl={champion.icon_url} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function PlayerPanel({ player, onClose }: { player: Player | null; onClose: () => void }) {
  const { t, locale } = useI18n();
  if (!player) return null;

  const { description, quote, highlight, arrival } = localizedPlayer(player, locale);
  const socials = playerSocials(player);
  const account = mainAccount(player);
  const champions = signatureChampions(player);
  const avatar = player.avatar_url ?? account?.profile_icon_url ?? null;
  const identity = [positionLabel(player.position, t.teams.positions), player.team_name].filter(Boolean).join(" · ");
  const hasStory = Boolean(description || quote || highlight || arrival || champions.length);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/*
        En-tête fixe et corps défilant séparés (retour du 2026-09-23 : une fiche
        bien remplie dépassait la fenêtre sans pouvoir défiler, et la page derrière
        scrollait à la place). `overscroll-contain` empêche ce défilement de
        « déborder » vers la page une fois arrivé en haut/bas de la fiche.
      */}
      <DialogContent className="flex max-h-[88svh] max-w-xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-border p-6 pb-5 text-left">
          <div className="flex items-center gap-4">
            <span className="player-disc is-portrait">
              {avatar ? (
                <img src={avatar} alt="" loading="lazy" referrerPolicy="no-referrer" />
              ) : (
                <span className="font-display">{initialsOf(player.handle)}</span>
              )}
            </span>
            <div className="min-w-0">
              <DialogTitle className="font-display text-3xl leading-none">{player.handle}</DialogTitle>
              <DialogDescription className="mt-1.5 text-xs uppercase tracking-[.12em]">{identity}</DialogDescription>
              {player.joined_on && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t.teams.since.replace("%s", formatDate(player.joined_on))}
                </p>
              )}
            </div>
          </div>
        </DialogHeader>

        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-6"
          onWheel={(event) => event.stopPropagation()}
        >
          {quote && <blockquote className="player-quote font-brush">« {quote} »</blockquote>}

          {description && <p className="mt-5 text-sm leading-relaxed text-muted-foreground">{description}</p>}

          {champions.length > 0 && (
            <Block title={t.teams.signatureTitle}>
              <ul className="flex flex-wrap gap-1.5">
                {champions.map((champion) => (
                  <ChampionChip key={champion.label} label={champion.label} iconUrl={champion.icon_url} />
                ))}
              </ul>
            </Block>
          )}

          {highlight && (
            <Block title={t.teams.highlightTitle}>
              <p className="text-sm leading-relaxed">{highlight}</p>
            </Block>
          )}

          {arrival && (
            <Block title={t.teams.arrivalTitle}>
              <p className="text-sm leading-relaxed">{arrival}</p>
            </Block>
          )}

          {socials.length > 0 && (
            <Block title={locale === "fr" ? "Réseaux" : "Socials"}>
              <ul className="flex flex-wrap items-center gap-1">
                {socials.map(({ network, url }) => {
                  const Icon = SOCIAL_ICON[network];
                  return (
                    <li key={network}>
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener"
                        aria-label={`${player.handle} — ${network}`}
                        className="grid size-9 place-items-center border border-transparent text-muted-foreground transition-colors hover:border-border hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Icon className="size-4" />
                      </a>
                    </li>
                  );
                })}
              </ul>
            </Block>
          )}

          {player.accounts.length > 0 && (
            <Block title={t.teams.accountsTitle}>
              <ul className={cn("grid gap-3", player.accounts.length > 1 && "sm:grid-cols-2")}>
                {player.accounts.map((account) => (
                  <AccountRow key={account.id} account={account} />
                ))}
              </ul>
            </Block>
          )}

          {!hasStory && player.accounts.length === 0 && (
            <p className="mt-6 text-sm text-muted-foreground">{t.teams.noStory}</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
