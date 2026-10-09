import { Info } from "lucide-react";
import { RoleGlyph } from "@/components/ladder/RoleGlyph";
import { positionLabel } from "@/components/teams/PlayerMedallion";
import { useI18n } from "@/contexts/AppProviders";
import { championRoleCandidates } from "@/data/championRoles";
import { championLabel, type LiveGameTile, type LiveParticipant } from "@/data/riot";
import { LINEUP_ORDER, type LinePosition } from "@/data/teams";
import { formatElapsedMinutes } from "@/lib/format";
import { positionIconUrl } from "@/lib/riotAssets";
import { cn } from "@/lib/utils";

/*
  Onglet « En ce moment » : une tuile par compte en jeu, lue en cache (aucun appel
  Riot déclenché par l'affichage, cf. useLiveGames). Riot ne fournit aucun score en
  direct par son API publique - la tuile montre qui joue quoi, pas le déroulé de
  la partie (cf. docs/joueurs-riot.md).

  Composition en 5 rangées (top/jungle/mid/bot/support) : Riot ne renvoie le poste
  d'AUCUN participant d'une partie en cours (contrairement à l'historique). On
  place avec certitude nos propres comptes, à leur poste habituel (`riot_accounts`
  en base, jamais un appel Riot) ; les autres participants - dont tous les
  adversaires - sont ensuite calés sur un poste vacant compatible avec leur
  champion (`championRoles.ts`, seule donnée dont on dispose en partie en cours),
  et seulement à défaut de correspondance dans l'ordre renvoyé par Riot : un
  classement plausible, pas une certitude.
*/

/** Range 10 participants (2 équipes de 5) sur les 5 rangées top→support, au mieux. */
function layoutByRole(participants: LiveParticipant[], teamId: number) {
  const team = participants.filter((p) => p.team_id === teamId);
  const slots: (LiveParticipant | null)[] = LINEUP_ORDER.map(() => null);
  const leftovers: LiveParticipant[] = [];
  for (const participant of team) {
    const position = participant.is_ours ? (participant.position as LinePosition | null) : null;
    const index = position ? LINEUP_ORDER.indexOf(position) : -1;
    if (index !== -1 && slots[index] === null) {
      slots[index] = participant;
    } else {
      leftovers.push(participant);
    }
  }
  for (let index = 0; index < LINEUP_ORDER.length; index++) {
    if (slots[index] !== null) continue;
    const role = LINEUP_ORDER[index];
    const matchIndex = leftovers.findIndex((p) => championRoleCandidates(p.champion_name).includes(role));
    if (matchIndex !== -1) {
      slots[index] = leftovers[matchIndex];
      leftovers.splice(matchIndex, 1);
    }
  }
  return slots.map((slot) => slot ?? leftovers.shift() ?? null);
}

function ChampionTile({ participant, align }: { participant: LiveParticipant; align: "left" | "right" }) {
  const label = championLabel(participant.champion_name);
  return (
    <div className={cn("live-role-side", align === "right" && "is-reversed")}>
      <span data-ours={participant.is_ours} className="live-champ">
        {participant.champion_icon_url && (
          <img src={participant.champion_icon_url} alt={label} loading="lazy" referrerPolicy="no-referrer" />
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{participant.display_name ?? label}</span>
        {participant.display_name && <span className="block truncate text-xs text-muted-foreground">{label}</span>}
      </span>
    </div>
  );
}

function BanRow({ bans, t }: { bans: LiveGameTile["bans"]; t: ReturnType<typeof useI18n>["t"] }) {
  const blue = bans.filter((b) => b.team_id === 100);
  const red = bans.filter((b) => b.team_id === 200);
  if (blue.length === 0 && red.length === 0) return null;
  return (
    <div className="mt-4">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t.ladderPage.liveBans}</p>
      <div className="live-bans-row mt-2">
        <div className="flex flex-wrap gap-1">
          {blue.map((ban, i) => (
            <span key={i} className="live-ban" title={championLabel(ban.champion_name)}>
              {ban.champion_icon_url && (
                <img src={ban.champion_icon_url} alt={championLabel(ban.champion_name)} loading="lazy" referrerPolicy="no-referrer" />
              )}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap justify-end gap-1">
          {red.map((ban, i) => (
            <span key={i} className="live-ban" title={championLabel(ban.champion_name)}>
              {ban.champion_icon_url && (
                <img src={ban.champion_icon_url} alt={championLabel(ban.champion_name)} loading="lazy" referrerPolicy="no-referrer" />
              )}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function LiveTile({ game }: { game: LiveGameTile }) {
  const { t } = useI18n();
  const blue = layoutByRole(game.participants, 100);
  const red = layoutByRole(game.participants, 200);
  const elapsed = formatElapsedMinutes(game.started_at);

  return (
    <li id={`live-${game.account_id}`} className="live-tile scroll-mt-24">
      <div className="flex items-center gap-2.5">
        <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-secondary">
          {game.profile_icon_url && <img src={game.profile_icon_url} alt="" loading="lazy" referrerPolicy="no-referrer" />}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold">{game.display_name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {game.player?.team_name ?? t.ladderPage.community}
            {elapsed && <> · {t.ladderPage.liveSince.replace("%s", elapsed)}</>}
          </p>
        </div>
        {game.queue_key && (
          <span className="status-chip status-open ml-auto shrink-0 uppercase">{game.queue_key}</span>
        )}
      </div>

      <p className="mt-4 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {t.ladderPage.liveComposition}
      </p>
      <div className="live-roles mt-2">
        {LINEUP_ORDER.map((role, index) => {
          const left = blue[index];
          const right = red[index];
          return (
            <div key={role} className="live-role-row">
              {left ? <ChampionTile participant={left} align="left" /> : <span />}
              <RoleGlyph url={positionIconUrl(role)} label={positionLabel(role, t.teams.positions)} className="live-role-icon" />
              {right ? <ChampionTile participant={right} align="right" /> : <span />}
            </div>
          );
        })}
      </div>

      <BanRow bans={game.bans} t={t} />
    </li>
  );
}

export function LiveTiles({ games }: { games: LiveGameTile[] }) {
  const { t } = useI18n();
  if (games.length === 0) {
    return <p className="border border-border p-8 text-center text-sm text-muted-foreground">{t.ladderPage.liveEmpty}</p>;
  }
  return (
    <div>
      <p className={cn("flex items-start gap-2 border border-border bg-surface p-3 text-xs text-muted-foreground")}>
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {t.ladderPage.liveNote}
      </p>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {games.map((game) => (
          <LiveTile key={game.account_id} game={game} />
        ))}
      </ul>
    </div>
  );
}
