import { useMemo, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { useFiche } from "@/components/fiche/useFiche";
import { accountName } from "@/components/ladder/useAccountTrigger";
import { RoleGlyph } from "@/components/ladder/RoleGlyph";
import { TeamBadge } from "@/components/ladder/TeamBadge";
import { positionLabel } from "@/components/teams/PlayerMedallion";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/contexts/AppProviders";
import { championLabel, rankLabel, winRatePercent, type Match, type RiotAccount } from "@/data/riot";
import { LINEUP_ORDER, type LinePosition } from "@/data/teams";
import { positionIconUrl } from "@/lib/riotAssets";
import { cn } from "@/lib/utils";

/*
  Le tableau du classement : recherche + filtres (rôle, équipe) client-side - une
  quarantaine de comptes au plus, un aller-retour serveur serait inutile. Trois
  en-têtes sont triables (palier, winrate, rôle) ; le rang affiché, lui, reste
  toujours celui du classement complet (pas la position dans le tri courant).
*/

type SortKey = "tier" | "winrate" | "role";
type SortDir = "asc" | "desc";
type Sort = { key: SortKey; dir: SortDir };

/** Pseudo-identifiant des comptes sans équipe, pour les traiter comme une entrée du filtre. */

function RecentGames({ matches }: { matches: Match[] }) {
  const { t } = useI18n();
  if (matches.length === 0) return <span className="text-xs text-muted-foreground">{t.ladderPage.noGames}</span>;
  return (
    <div className="flex gap-1">
      {matches.map((match) => {
        const kda =
          match.deaths === 0
            ? `${match.kills}/${match.deaths}/${match.assists} (perfect)`
            : `${match.kills}/${match.deaths}/${match.assists}`;
        return (
          <span
            key={match.match_id}
            data-win={match.win}
            className="recent-game"
            title={`${championLabel(match.champion_name)} - ${kda}`}
          >
            {match.champion_icon_url && (
              <img src={match.champion_icon_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
            )}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Habillage du rang au classement complet (retour du 2026-10-02) : or (1-3), rouge vif (4-10), bronze (11-20), puis la
 * couleur par défaut. Posé en `data-place` sur la ligne ; les couleurs vivent dans `da.css` (`.ladder-table`).
 */
function placeTone(position: number): "gold" | "crimson" | "bronze" | undefined {
  if (position >= 1 && position <= 3) return "gold";
  if (position <= 10) return "crimson";
  if (position <= 20) return "bronze";
  return undefined;
}

function isCommunity(account: RiotAccount): boolean {
  return !account.player?.teams.length;
}

function SortIndicator({ active, dir }: { active: boolean; dir: SortDir }) {
  return (
    <ChevronDown
      aria-hidden="true"
      className={cn("size-3 shrink-0 transition-transform", active ? "opacity-100" : "opacity-30", active && dir === "asc" && "rotate-180")}
    />
  );
}

export function LadderTable({
  accounts,
  onOpenLive,
}: {
  accounts: RiotAccount[];
  onOpenLive: (accountId: string) => void;
}) {
  const { t } = useI18n();
  const { openPlayer } = useFiche();
  const [search, setSearch] = useState("");
  const [roles, setRoles] = useState<Set<LinePosition>>(() => new Set(LINEUP_ORDER));
  const [teamIds, setTeamIds] = useState<Set<string> | null>(null); // null = toutes les équipes
  const [showCommunity, setShowCommunity] = useState(true);
  const [sort, setSort] = useState<Sort>({ key: "tier", dir: "desc" });

  const rankById = useMemo(() => new Map(accounts.map((account, index) => [account.id, index + 1])), [accounts]);

  /** Un compte sans équipe du Cercle (sans joueur, ou joueur sans équipe) fait partie de la communauté. */
  const hasCommunity = useMemo(() => accounts.some(isCommunity), [accounts]);

  const teams = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; color: string | null }>();
    for (const account of accounts) {
      for (const team of account.player?.teams ?? []) {
        if (!byId.has(team.id)) byId.set(team.id, { id: team.id, name: team.name, color: team.color });
      }
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [accounts]);

  function toggleRole(role: LinePosition) {
    setRoles((current) => {
      const next = new Set(current);
      if (next.has(role)) next.delete(role);
      else next.add(role);
      return next;
    });
  }

  /**
   * Restreindre à une ou plusieurs équipes veut dire « ne voir que leurs joueurs » : on décoche alors la communauté
   * (la case permet de la réafficher). Revenir à « toutes les équipes » la remet. Entre deux sélections partielles,
   * le choix de la personne n'est pas touché.
   */
  function applyTeamIds(next: Set<string> | null) {
    if ((teamIds === null) !== (next === null)) setShowCommunity(next === null);
    setTeamIds(next);
  }

  function toggleTeam(teamId: string) {
    const next = new Set(teamIds ?? teams.map((team) => team.id));
    if (next.has(teamId)) next.delete(teamId);
    else next.add(teamId);
    applyTeamIds(next.size === teams.length ? null : next); // tout recoché = plus de filtre
  }

  /** « Toutes les équipes » : cochée, un clic vide la sélection (on coche ensuite l'équipe voulue) ; sinon elle remet tout. */
  function toggleAllTeams() {
    applyTeamIds(teamIds === null ? new Set() : null);
  }

  function toggleSort(key: SortKey) {
    setSort((current) => {
      if (current.key === key) return { key, dir: current.dir === "desc" ? "asc" : "desc" };
      return { key, dir: key === "role" ? "asc" : "desc" };
    });
  }

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return accounts.filter((account) => {
      if (query) {
        const haystack = `${account.display_name} ${account.riot_id} ${account.player?.handle ?? ""}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      const position = account.player?.position as LinePosition | undefined;
      if (position && LINEUP_ORDER.includes(position) && !roles.has(position)) return false;
      if (isCommunity(account)) return showCommunity;
      return !teamIds || Boolean(account.player?.teams.some((team) => teamIds.has(team.id)));
    });
  }, [accounts, search, roles, teamIds, showCommunity]);

  const sorted = useMemo(() => {
    if (sort.key === "tier") return sort.dir === "desc" ? filtered : [...filtered].reverse();
    if (sort.key === "winrate") {
      return [...filtered].sort((a, b) => {
        const wa = winRatePercent(a);
        const wb = winRatePercent(b);
        if (wa === null && wb === null) return 0;
        if (wa === null) return 1;
        if (wb === null) return -1;
        return sort.dir === "desc" ? wb - wa : wa - wb;
      });
    }
    const roleRank = (account: RiotAccount) => {
      const position = account.player?.position as LinePosition | undefined;
      const index = position ? LINEUP_ORDER.indexOf(position) : -1;
      return index === -1 ? Number.MAX_SAFE_INTEGER : index;
    };
    return [...filtered].sort((a, b) => {
      const ra = roleRank(a);
      const rb = roleRank(b);
      if (ra === Number.MAX_SAFE_INTEGER && rb === Number.MAX_SAFE_INTEGER) return 0;
      if (ra === Number.MAX_SAFE_INTEGER) return 1;
      if (rb === Number.MAX_SAFE_INTEGER) return -1;
      return sort.dir === "asc" ? ra - rb : rb - ra;
    });
  }, [filtered, sort]);

  /** Ouvre la fiche du joueur (modale, `?joueur=`) ; tout compte rattaché à un joueur en a une, équipe ou non. */
  function openFiche(account: RiotAccount) {
    const player = account.player;
    if (!player) return;
    openPlayer(player.handle);
  }

  const teamTriggerLabel = (() => {
    if (teamIds === null) return t.ladderPage.teamFilterAll;
    if (teamIds.size === 0) return t.ladderPage.teamFilterNone;
    if (teamIds.size === 1) return teams.find((team) => teamIds.has(team.id))?.name ?? "1";
    return `${teamIds.size}/${teams.length}`;
  })();

  return (
    <div>
      <div className="lt-tools">
        <div className="lt-field lt-search">
          <span className="lt-label">{t.ladderPage.searchLabel}</span>
          <label className="relative block">
            <Search className="lt-search-icon" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.ladderPage.searchPlaceholder}
              className="lt-input"
            />
          </label>
        </div>

        <div className="lt-field">
          <span className="lt-label">{t.ladderPage.roleFilterLabel}</span>
          <div className="flex gap-1.5">
            {LINEUP_ORDER.map((role) => (
              <button
                key={role}
                type="button"
                aria-pressed={roles.has(role)}
                onClick={() => toggleRole(role)}
                title={positionLabel(role, t.teams.positions)}
                className="role-filter-btn"
              >
                <RoleGlyph url={positionIconUrl(role)} label={positionLabel(role, t.teams.positions)} />
              </button>
            ))}
          </div>
        </div>

        <div className="lt-field lt-team">
          <span className="lt-label">{t.ladderPage.teamFilterLabel}</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="lt-input lt-select">
                <span className="truncate">{teamTriggerLabel}</span>
                <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[16rem]">
              <DropdownMenuCheckboxItem
                checked={teamIds === null}
                onCheckedChange={toggleAllTeams}
                onSelect={(event) => event.preventDefault()}
              >
                {t.ladderPage.teamFilterAll}
              </DropdownMenuCheckboxItem>
              {teams.map((team) => (
                <DropdownMenuCheckboxItem
                  key={team.id}
                  checked={teamIds === null || teamIds.has(team.id)}
                  onCheckedChange={() => toggleTeam(team.id)}
                  onSelect={(event) => event.preventDefault()}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: team.color ?? "var(--color-border)" }}
                      aria-hidden="true"
                    />
                    {team.name}
                  </span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {hasCommunity && (
          <label className="lt-check">
            <input type="checkbox" checked={showCommunity} onChange={(e) => setShowCommunity(e.target.checked)} />
            {t.ladderPage.showCommunity}
          </label>
        )}
      </div>

      {sorted.length === 0 ? (
        <p className="notice mt-8">{teamIds?.size === 0 ? t.ladderPage.teamFilterPick : t.ladderPage.noResults}</p>
      ) : (
        <div className="tablewrap">
          <table className="rk ladder-table">
            <thead>
              <tr>
                <th style={{ width: 70 }}>{t.rank}</th>
                <th>{t.player}</th>
                <th>
                  <button type="button" onClick={() => toggleSort("role")} className="th-sort">
                    {t.ladderPage.roleFilterLabel}
                    <SortIndicator active={sort.key === "role"} dir={sort.dir} />
                  </button>
                </th>
                <th>{t.ladderPage.teamFilterLabel}</th>
                <th>
                  <button type="button" onClick={() => toggleSort("tier")} className="th-sort">
                    {t.tier}
                    <SortIndicator active={sort.key === "tier"} dir={sort.dir} />
                  </button>
                </th>
                <th>{t.record}</th>
                <th>
                  <button type="button" onClick={() => toggleSort("winrate")} className="th-sort">
                    {t.winrate}
                    <SortIndicator active={sort.key === "winrate"} dir={sort.dir} />
                  </button>
                </th>
                <th className="champ-col">{t.ladderPage.recentGames}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((account) => {
                const player = account.player;
                const rank = rankLabel(account, t.teams.tiers);
                const winRate = winRatePercent(account);
                const clickable = Boolean(player);
                const ladderPosition = rankById.get(account.id) ?? 0;
                return (
                  <tr
                    key={account.id}
                    data-live={account.is_in_game || undefined}
                    data-place={placeTone(ladderPosition)}
                    className={cn("ladder-row", ladderPosition === 1 && "first", clickable && "is-clickable")}
                    tabIndex={clickable ? 0 : undefined}
                    onClick={clickable ? () => openFiche(account) : undefined}
                    onKeyDown={
                      clickable
                        ? (event) => {
                            if (event.key === "Enter") openFiche(account);
                          }
                        : undefined
                    }
                  >
                    <td className="r">{String(ladderPosition).padStart(2, "0")}</td>
                    <td>
                      <div className="lt-player">
                        <span className="av sm">
                          {account.profile_icon_url ? (
                            <img src={account.profile_icon_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                          ) : (
                            accountName(account)[0]?.toUpperCase()
                          )}
                        </span>
                        <div className="min-w-0">
                          {/* Première ligne : le pseudo du joueur rattaché (le même pour tous ses comptes),
                              à défaut le nom du compte ; le Riot ID reste en seconde ligne. */}
                          <p className="lt-name">{accountName(account)}</p>
                          <p className="lt-riot">{account.riot_id}</p>
                        </div>
                        {account.is_in_game && (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpenLive(account.id);
                            }}
                            className="status-chip status-open shrink-0"
                            title={t.ladderPage.openTile}
                          >
                            {t.ladderPage.inGame}
                          </button>
                        )}
                      </div>
                    </td>
                    <td>
                      {player && player.position_icon_url ? (
                        <RoleGlyph url={player.position_icon_url} label={positionLabel(player.position, t.teams.positions)} />
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </td>
                    <td>
                      {player?.team_slug && player.team_name ? (
                        <TeamBadge slug={player.team_slug} name={player.team_name} color={player.team_color} />
                      ) : (
                        <span className="text-muted-foreground">{t.ladderPage.community}</span>
                      )}
                    </td>
                    <td>
                      <span className="lt-tier">
                        {account.emblem_url && (
                          <img src={account.emblem_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                        )}
                        <span>
                          <span className="tier">{rank ?? t.teams.unranked}</span>
                          {rank && (
                            <span className="lt-lp">
                              {account.league_points} {t.lp}
                            </span>
                          )}
                        </span>
                      </span>
                    </td>
                    <td className="tabular-nums">
                      {account.wins} / {account.losses}
                    </td>
                    <td className={cn("lt-wr", winRate !== null && winRate >= 55 && "is-high")}>
                      {winRate !== null ? `${winRate}%` : "-"}
                    </td>
                    <td className="champ-col">
                      <RecentGames matches={account.recent_matches} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
