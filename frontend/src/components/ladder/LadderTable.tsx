import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Search } from "lucide-react";
import { RoleGlyph } from "@/components/ladder/RoleGlyph";
import { TeamBadge } from "@/components/ladder/TeamBadge";
import { CertifiedBadge } from "@/components/teams/CertifiedBadge";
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
  Le tableau du classement : recherche + filtres (rôle, équipe) client-side — une
  quarantaine de comptes au plus, un aller-retour serveur serait inutile. Trois
  en-têtes sont triables (palier, winrate, rôle) ; le rang affiché, lui, reste
  toujours celui du classement complet (pas la position dans le tri courant).
*/

type SortKey = "tier" | "winrate" | "role";
type SortDir = "asc" | "desc";
type Sort = { key: SortKey; dir: SortDir };

/** Pseudo-identifiant des comptes sans équipe, pour les traiter comme une entrée du filtre. */
const COMMUNITY_ID = "__community__";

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
            title={`${championLabel(match.champion_name)} — ${kda}`}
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

/** Habillage du rang : or (1-3), rouge vif (4-10), bronze (11-20), puis la couleur par défaut. */
function rankAccentClass(rank: number) {
  if (rank <= 3) return "text-[var(--color-medal-gold)]";
  if (rank <= 10) return "text-[var(--color-rank-crimson)]";
  if (rank <= 20) return "text-[var(--color-medal-bronze)]";
  return "";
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
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [roles, setRoles] = useState<Set<LinePosition>>(() => new Set(LINEUP_ORDER));
  const [teamIds, setTeamIds] = useState<Set<string> | null>(null); // null = toutes les équipes
  const [sort, setSort] = useState<Sort>({ key: "tier", dir: "desc" });

  const rankById = useMemo(() => new Map(accounts.map((account, index) => [account.id, index + 1])), [accounts]);

  const teams = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; color: string | null }>();
    let hasCommunity = false;
    for (const account of accounts) {
      const player = account.player;
      if (player?.team_id && !byId.has(player.team_id)) {
        byId.set(player.team_id, { id: player.team_id, name: player.team_name ?? "", color: player.team_color });
      } else if (!player) {
        hasCommunity = true;
      }
    }
    const sorted = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
    return hasCommunity ? [...sorted, { id: COMMUNITY_ID, name: t.ladderPage.community, color: null }] : sorted;
  }, [accounts, t.ladderPage.community]);

  function toggleRole(role: LinePosition) {
    setRoles((current) => {
      const next = new Set(current);
      if (next.has(role)) next.delete(role);
      else next.add(role);
      return next;
    });
  }

  function toggleTeam(teamId: string) {
    setTeamIds((current) => {
      const base = current ?? new Set(teams.map((team) => team.id));
      const next = new Set(base);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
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
      if (teamIds && !teamIds.has(account.player?.team_id ?? COMMUNITY_ID)) return false;
      return true;
    });
  }, [accounts, search, roles, teamIds]);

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

  function openPlayer(account: RiotAccount) {
    const player = account.player;
    if (!player?.team_slug) return;
    navigate(`/equipes/${player.team_slug}?joueur=${encodeURIComponent(player.handle)}`);
  }

  const selectedTeamCount = teamIds ? teamIds.size : teams.length;

  return (
    <div>
      <div className="flex flex-col gap-5 sm:flex-row sm:flex-wrap sm:items-start">
        <div className="w-full sm:max-w-md sm:flex-1">
          <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t.ladderPage.searchLabel}
          </span>
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.ladderPage.searchPlaceholder}
              className="h-11 w-full border border-border bg-background pl-10 pr-3 text-sm outline-none focus-visible:border-primary"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-start gap-5 sm:ml-auto">
          <div>
            <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t.ladderPage.roleFilterLabel}
            </span>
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

          <div className="w-full sm:w-64">
            <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t.ladderPage.teamFilterLabel}
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex h-10 w-full items-center justify-between gap-2 border border-border bg-background px-3 text-sm outline-none focus-visible:border-primary"
                >
                  {teamIds ? `${selectedTeamCount}/${teams.length}` : t.ladderPage.teamFilterAll}
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-72 min-w-[16rem]">
                <DropdownMenuCheckboxItem
                  checked={teamIds === null}
                  onCheckedChange={() => setTeamIds(null)}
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
        </div>
      </div>

      {sorted.length === 0 ? (
        <p className="mt-8 border border-border p-8 text-center text-sm text-muted-foreground">{t.ladderPage.noResults}</p>
      ) : (
        <div className="mt-6 overflow-x-auto border border-border">
          <table className="w-full min-w-[880px] border-collapse text-left text-sm">
            <thead className="bg-surface text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-3">{t.rank}</th>
                <th className="px-3 py-3">{t.player}</th>
                <th className="px-3 py-3">
                  <button type="button" onClick={() => toggleSort("role")} className="inline-flex items-center gap-1 hover:text-foreground">
                    {t.ladderPage.roleFilterLabel}
                    <SortIndicator active={sort.key === "role"} dir={sort.dir} />
                  </button>
                </th>
                <th className="px-3 py-3">{t.ladderPage.teamFilterLabel}</th>
                <th className="px-3 py-3">
                  <button type="button" onClick={() => toggleSort("tier")} className="inline-flex items-center gap-1 hover:text-foreground">
                    {t.tier}
                    <SortIndicator active={sort.key === "tier"} dir={sort.dir} />
                  </button>
                </th>
                <th className="px-3 py-3">{t.record}</th>
                <th className="px-3 py-3">
                  <button type="button" onClick={() => toggleSort("winrate")} className="inline-flex items-center gap-1 hover:text-foreground">
                    {t.winrate}
                    <SortIndicator active={sort.key === "winrate"} dir={sort.dir} />
                  </button>
                </th>
                <th className="champ-col px-3 py-3">{t.ladderPage.recentGames}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((account) => {
                const player = account.player;
                const rank = rankLabel(account, t.teams.tiers);
                const winRate = winRatePercent(account);
                const clickable = Boolean(player?.team_slug);
                const ladderPosition = rankById.get(account.id) ?? 0;
                const ladderRank = { rank: ladderPosition, accent: rankAccentClass(ladderPosition) };
                return (
                  <tr
                    key={account.id}
                    data-live={account.is_in_game || undefined}
                    tabIndex={clickable ? 0 : undefined}
                    onClick={clickable ? () => openPlayer(account) : undefined}
                    onKeyDown={
                      clickable
                        ? (event) => {
                            if (event.key === "Enter") openPlayer(account);
                          }
                        : undefined
                    }
                    className={cn("ladder-row border-t border-border", clickable && "cursor-pointer hover:bg-secondary/40")}
                  >
                    <td className={cn("px-3 py-3 font-display text-lg tabular-nums", ladderRank.accent || "text-muted-foreground")}>
                      {String(ladderRank.rank).padStart(2, "0")}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2.5">
                        <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-secondary">
                          {account.profile_icon_url && (
                            <img src={account.profile_icon_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                          )}
                        </span>
                        <div className="min-w-0">
                          {/* Première ligne : le pseudo du joueur rattaché (le même pour tous ses comptes),
                              à défaut le nom du compte ; le Riot ID reste en seconde ligne. */}
                          <p className={cn("flex items-center gap-1.5 font-semibold", ladderRank.accent)}>
                            <span className="truncate">{player?.handle ?? account.display_name}</span>
                            {player?.is_approved && <CertifiedBadge />}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">{account.riot_id}</p>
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
                    <td className="px-3 py-3">
                      {player && player.position_icon_url ? (
                        <RoleGlyph url={player.position_icon_url} label={positionLabel(player.position, t.teams.positions)} />
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {player?.team_slug && player.team_name ? (
                        <TeamBadge slug={player.team_slug} name={player.team_name} color={player.team_color} />
                      ) : (
                        <span className="text-muted-foreground">{t.ladderPage.community}</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-2">
                        {account.emblem_url && (
                          <img src={account.emblem_url} alt="" className="size-6" loading="lazy" referrerPolicy="no-referrer" />
                        )}
                        <span>
                          <span className="block font-semibold leading-tight">{rank ?? t.teams.unranked}</span>
                          {rank && <span className="block text-xs tabular-nums text-muted-foreground">{account.league_points} {t.lp}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      {account.wins} / {account.losses}
                    </td>
                    <td
                      className={cn(
                        "px-3 py-3 font-semibold tabular-nums",
                        winRate !== null && winRate >= 55 && "text-[var(--color-accent-gold)]",
                      )}
                    >
                      {winRate !== null ? `${winRate}%` : "—"}
                    </td>
                    <td className="champ-col px-3 py-3">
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
