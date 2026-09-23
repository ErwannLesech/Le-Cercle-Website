import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { mainAccount, type Player, type Position } from "@/data/teams";
import { rankLabel } from "@/data/riot";
import { initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";

/*
  Le médaillon remplace la photo : nos joueurs sont « en ligne », on n'a pas de
  portrait. L'identité vient donc de l'icône d'invocateur (déjà en base, aucune
  saisie), traitée en encre (noir et blanc, couleur au survol), du pseudo en
  typographie d'affichage et de l'emblème de rang. Tout est facultatif : sans
  compte Riot ni avatar, il reste les initiales et le pseudo — la fiche ne
  laisse aucun trou.
*/

type Size = "sm" | "md" | "lg";

/** Drapeau en emoji depuis un code pays ISO (« fr » → 🇫🇷). */
function flagOf(country: string | null): string | null {
  if (!country || country.length !== 2) return null;
  const base = 0x1f1e6;
  return Array.from(country.toUpperCase())
    .map((letter) => String.fromCodePoint(base + letter.charCodeAt(0) - 65))
    .join("");
}

export function positionLabel(position: string, labels: Record<string, string>) {
  return labels[position as Position] ?? labels.other;
}

/** Disque du joueur : icône d'invocateur, avatar saisi, ou initiales. */
function PlayerDisc({ player, className }: { player: Player; className?: string }) {
  const [failed, setFailed] = useState(false);
  const account = mainAccount(player);
  const source = player.avatar_url ?? account?.profile_icon_url ?? null;
  const src = source && !failed ? source : null;
  return (
    <span className={cn("player-disc", className)}>
      {src ? (
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        <span className="font-display">{initialsOf(player.handle)}</span>
      )}
    </span>
  );
}

/** Emblème du rang SoloQ, en pastille sur le médaillon (rien si non classé). */
function RankBadge({ player }: { player: Player }) {
  const account = mainAccount(player);
  if (!account?.emblem_url) return null;
  return (
    <span className="player-rank" aria-hidden="true">
      <img src={account.emblem_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
    </span>
  );
}

export function PlayerMedallion({
  player,
  size = "md",
  onOpen,
}: {
  player: Player;
  size?: Size;
  onOpen: (player: Player) => void;
}) {
  const { t } = useI18n();
  const account = mainAccount(player);
  const rank = account ? rankLabel(account, t.teams.tiers) : null;
  const flag = flagOf(player.country);
  // Un médaillon sans récit reste cliquable (comptes de jeu, réseaux) : on le signale
  // seulement aux lecteurs d'écran quand il y a vraiment quelque chose à lire.
  const hasStory = Boolean(
    player.quote || player.description || player.highlight || player.arrival || player.signature_champions.length,
  );

  return (
    <button
      type="button"
      data-size={size}
      data-live={account?.is_in_game || undefined}
      className="player-medallion"
      aria-label={t.teams.openPlayer.replace("%s", player.handle)}
      onClick={() => onOpen(player)}
    >
      <span className="player-disc-wrap">
        <PlayerDisc player={player} />
        <RankBadge player={player} />
        {account?.is_in_game && <span className="player-live" aria-hidden="true" />}
      </span>
      <span className="player-position">{positionLabel(player.position, t.teams.positions)}</span>
      <span className="player-handle font-display">{player.handle}</span>
      <span className="player-meta">
        {flag && <span aria-hidden="true">{flag}</span>}
        {rank ?? (account ? t.teams.unranked : null)}
        {/* Le point rouge se lit au premier coup d'œil, l'info reste dite pour les lecteurs d'écran. */}
        {account?.is_in_game && <span className="sr-only">{t.teams.inGame}</span>}
      </span>
      {hasStory && (
        <span className="player-hint" aria-hidden="true">
          {t.teams.viewProfile}
          <ChevronRight className="size-3" />
        </span>
      )}
    </button>
  );
}

/** Emplacement vide de la ligne de composition : le poste reste visible, sans joueur. */
export function EmptySlot({ position }: { position: string }) {
  const { t } = useI18n();
  return (
    <div className="player-medallion is-empty" data-size="md" aria-hidden="true">
      <span className="player-disc-wrap">
        <span className="player-disc is-empty" />
      </span>
      <span className="player-position">{positionLabel(position, t.teams.positions)}</span>
      <span className="player-handle font-display text-muted-foreground">—</span>
      <span className="player-meta">{t.teams.emptySlot}</span>
    </div>
  );
}
