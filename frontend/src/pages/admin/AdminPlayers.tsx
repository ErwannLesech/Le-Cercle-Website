import { CertifiedBadge } from "@/components/teams/CertifiedBadge";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { inputClass } from "@/components/admin/Field";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import {
  adminDeletePlayer,
  adminListPlayers,
  adminListTeams,
  mainAccount,
  POSITION_LABEL,
  type PlayerAdmin,
  type Position,
} from "@/data/teams";
import { useAsync } from "@/hooks/useAsync";
import { initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";

type Filter = "all" | "hidden" | "noteam" | "noaccount";

const FILTER_LABEL: Record<Filter, string> = {
  all: "Tous",
  hidden: "Masqués",
  noteam: "Sans équipe",
  noaccount: "Sans compte Riot",
};

const MATCHES: Record<Filter, (player: PlayerAdmin) => boolean> = {
  all: () => true,
  hidden: (player) => !player.is_visible,
  noteam: (player) => player.team_id === null,
  noaccount: (player) => player.accounts.length === 0,
};

const FILTERS = Object.keys(FILTER_LABEL) as Filter[];

export function AdminPlayers() {
  const { data, error, loading, reload } = useAsync(adminListPlayers, []);
  const { data: teams } = useAsync(adminListTeams, []);
  const { notify } = useToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [teamFilter, setTeamFilter] = useState("");
  const [toDelete, setToDelete] = useState<PlayerAdmin | null>(null);

  const rows = useMemo(() => data ?? [], [data]);
  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((key) => [key, rows.filter(MATCHES[key]).length])) as Record<Filter, number>,
    [rows],
  );
  const visible = rows.filter(MATCHES[filter]).filter((player) => !teamFilter || player.team_id === teamFilter);

  return (
    <section>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl">Joueurs</h1>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link to="/equipes" target="_blank" rel="noopener">
              Voir sur le site
              <ExternalLink />
            </Link>
          </Button>
          <Button asChild className="text-primary-foreground!">
            <Link to="/admin/joueurs/nouveau">
              <Plus />
              Nouveau joueur
            </Link>
          </Button>
        </div>
      </header>

      <p className="mt-6 max-w-2xl text-sm text-muted-foreground">
        Une fiche joueur est une <strong>personne</strong> : elle porte ses comptes Riot (le staff n’en a aucun).
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-b border-border">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrer les joueurs">
          {FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
              className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:font-medium aria-pressed:text-foreground"
            >
              {FILTER_LABEL[key]} <span className="tabular-nums text-xs">({counts[key]})</span>
            </button>
          ))}
        </div>
        <label className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
          Équipe
          <select
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className={cn(inputClass, "h-9 w-auto")}
            aria-label="Filtrer par équipe"
          >
            <option value="">Toutes les équipes</option>
            {(teams ?? []).map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {loading && (
        <p role="status" className="py-10 text-center text-sm text-muted-foreground">
          Chargement…
        </p>
      )}
      {error && (
        <div role="alert" className="mt-6 border border-border p-6 text-center">
          <p>Impossible de charger les joueurs ({error.message}).</p>
          <Button variant="outline" className="mt-4" onClick={reload}>
            Réessayer
          </Button>
        </div>
      )}
      {data && visible.length === 0 && (
        <p className="py-14 text-center text-muted-foreground">
          {rows.length === 0 ? "Aucun joueur pour l’instant. Ajoute le premier !" : "Aucun joueur dans cette catégorie."}
        </p>
      )}

      <ul className="divide-y divide-border">
        {visible.map((player) => {
          const account = mainAccount(player);
          return (
            <li key={player.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div className="flex min-w-0 items-center gap-4">
                <span className="player-disc is-compact">
                  {player.avatar_url ?? account?.profile_icon_url ? (
                    <img
                      src={player.avatar_url ?? account?.profile_icon_url ?? undefined}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="font-display">{initialsOf(player.handle)}</span>
                  )}
                </span>
                <div className="min-w-0">
                  <Link
                    to={`/admin/joueurs/${player.id}`}
                    className="block truncate font-display text-xl hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {player.handle}
                  </Link>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                    <span>{POSITION_LABEL[player.position as Position] ?? player.position}</span>
                    {player.team_name && <span>{player.team_name}</span>}
                    {!player.team_name && player.is_global_staff && <span className="status-chip">Staff global</span>}
                    {!player.team_name && !player.is_global_staff && <span className="status-chip">Communauté</span>}
                    {player.is_approved && <CertifiedBadge />}
                    {player.is_substitute && <span className="status-chip">Remplaçant</span>}
                    {!player.is_visible && <span className="status-chip">Masqué</span>}
                    {account ? <span>{account.riot_id}</span> : <span className="status-chip">Sans compte Riot</span>}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button asChild variant="ghost" size="sm">
                  <Link to={`/admin/joueurs/${player.id}`}>
                    <Pencil />
                    Modifier
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Supprimer « ${player.handle} »`}
                  onClick={() => setToDelete(player)}
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <ConfirmDelete
        title={toDelete?.handle ?? null}
        question="Supprimer ce joueur ?"
        consequence="sera supprimé définitivement, avec ses comptes Riot. Pour le retirer seulement du site, masque-le."
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          await adminDeletePlayer(toDelete.id);
          notify("Joueur supprimé.");
          reload();
        }}
      />
    </section>
  );
}
