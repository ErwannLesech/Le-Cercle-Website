import { useState, type ComponentType, type ReactNode } from "react";
import { FaDiscord, FaInstagram, FaTiktok, FaTwitch, FaXTwitter, FaYoutube } from "react-icons/fa6";
import { Globe, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CertifiedBadge } from "@/components/teams/CertifiedBadge";
import { Flag } from "@/components/teams/Flag";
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
 * Rang sur une file : emblème, palier, LP, puis victoires / défaites et winrate de
 * cette file. Les deux files sont toujours montrées côte à côte (SoloQ, Flex), même
 * vides, pour que les comptes s'alignent d'une ligne à l'autre.
 */
function QueueRank({
  queue,
  entry,
  tierNames,
  unranked,
}: {
  queue: RankedQueue;
  entry: RankedEntry | null;
  tierNames: Record<string, string>;
  unranked: string;
}) {
  const winrate = entry ? winRatePercent(entry) : null;
  return (
    <div className="queue-rank flex-col !items-start" data-queue={queue}>
      <span className="queue-rank-label">{QUEUE_LABEL[queue]}</span>
      {entry ? (
        <>
          <div className="mt-1 flex items-center gap-2">
            {entry.emblem_url && (
              <img src={entry.emblem_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
            )}
            <span>
              <b>{queueRankLabel(entry, tierNames)}</b>
              <span className="text-muted-foreground"> · {entry.league_points} LP</span>
            </span>
          </div>
          {entry.wins + entry.losses > 0 && (
            <p className="mt-1.5 text-xs tabular-nums text-muted-foreground">
              {entry.wins}V / {entry.losses}D · {winrate === null ? "—" : `${winrate} %`}
            </p>
          )}
        </>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">{unranked}</p>
      )}
    </div>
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

/** Icône d'invocateur du compte Riot, la preuve que le compte a bien été retrouvé chez Riot. */
function SummonerIcon({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return null;
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="size-10 shrink-0 rounded-full border border-border bg-secondary object-cover"
    />
  );
}

/**
 * Un compte de jeu : identité, puis SoloQ et Flex en parallèle. Réutilisé par l'onglet
 * Compte, avec `onRemove` en plus (bouton corbeille) — absent sur la fiche publique.
 */
export function AccountRow({
  account,
  onRemove,
  removing,
}: {
  account: RiotAccount;
  onRemove?: () => void;
  removing?: boolean;
}) {
  const { t } = useI18n();
  return (
    <li className="account-row">
      <div className="flex items-center gap-3">
        <SummonerIcon url={account.profile_icon_url} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{account.riot_id}</p>
          {account.summoner_level != null && (
            <p className="text-[11px] tabular-nums text-muted-foreground">
              {t.teams.level.replace("%s", String(account.summoner_level))}
            </p>
          )}
        </div>
        {account.is_in_game && <span className="status-chip status-open shrink-0">{t.teams.inGame}</span>}
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            disabled={removing}
            aria-label={t.accountPage.removeAccount}
            title={t.accountPage.removeAccount}
            className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <Trash2 className="size-4" />
          </button>
        )}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-4" aria-label={t.teams.rankLabel}>
        {RANKED_QUEUES.map((queue) => (
          <QueueRank
            key={queue}
            queue={queue}
            entry={rankFor(account, queue) ?? null}
            tierNames={t.teams.tiers}
            unranked={t.teams.unranked}
          />
        ))}
      </div>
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
              <DialogTitle className="font-display flex items-center gap-2.5 text-3xl leading-none">
                {player.handle}
                {player.is_approved && <CertifiedBadge />}
                <Flag country={player.country} className="h-4 w-auto rounded-[2px]" />
              </DialogTitle>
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
              <ul className="grid gap-3">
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
