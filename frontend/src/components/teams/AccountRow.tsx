import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { RANKED_QUEUES, queueRankLabel, rankFor, winRatePercent, type RankedEntry, type RankedQueue, type RiotAccount } from "@/data/riot";

/*
  Un compte de jeu avec ses rangs SoloQ et Flex, utilisé par l'onglet Compte (avec le bouton corbeille). La fiche
  publique d'un joueur, elle, est la modale de la DA (components/fiche/FicheCard.tsx).
*/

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
              {entry.wins}V / {entry.losses}D · {winrate === null ? "-" : `${winrate} %`}
            </p>
          )}
        </>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">{unranked}</p>
      )}
    </div>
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
 * Compte, avec `onRemove` en plus (bouton corbeille) - absent sur la fiche publique.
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
