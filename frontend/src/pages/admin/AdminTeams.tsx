import { useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { adminDeleteTeam, adminListTeams, type TeamAdmin } from "@/data/teams";
import { useAsync } from "@/hooks/useAsync";
import { initialsOf } from "@/lib/format";

export function AdminTeams() {
  const { data, error, loading, reload } = useAsync(adminListTeams, []);
  const { notify } = useToast();
  const [toDelete, setToDelete] = useState<TeamAdmin | null>(null);
  const teams = data ?? [];

  return (
    <section>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl">Équipes</h1>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link to="/equipes" target="_blank" rel="noopener">
              Voir sur le site
              <ExternalLink />
            </Link>
          </Button>
          {/* `!` : cf. la règle globale `a { color: inherit }` (theme.css). */}
          <Button asChild className="text-primary-foreground!">
            <Link to="/admin/equipes/nouveau">
              <Plus />
              Nouvelle équipe
            </Link>
          </Button>
        </div>
      </header>

      <p className="mt-6 max-w-2xl text-sm text-muted-foreground">
        L’effectif se compose depuis la rubrique <Link to="/admin/joueurs" className="underline">Joueurs</Link>.
      </p>

      {loading && (
        <p role="status" className="py-10 text-center text-sm text-muted-foreground">
          Chargement…
        </p>
      )}
      {error && (
        <div role="alert" className="mt-6 border border-border p-6 text-center">
          <p>Impossible de charger les équipes ({error.message}).</p>
          <Button variant="outline" className="mt-4" onClick={reload}>
            Réessayer
          </Button>
        </div>
      )}
      {data && teams.length === 0 && (
        <p className="py-14 text-center text-muted-foreground">Aucune équipe pour l’instant. Crée la première !</p>
      )}

      <ul className="mt-6 divide-y divide-border">
        {teams.map((team) => (
          <li key={team.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="flex min-w-0 items-center gap-4">
              <span className="team-mark is-compact">
                {team.logo_url ? (
                  <img src={team.logo_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
                ) : (
                  <span className="font-display">{initialsOf(team.name)}</span>
                )}
              </span>
              <div className="min-w-0">
                <Link
                  to={`/admin/equipes/${team.id}`}
                  className="block truncate font-display text-xl hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {team.name}
                </Link>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                  <span>/{team.slug}</span>
                  {team.division && <span>{team.division}</span>}
                  <span>
                    {team.player_count} joueur{team.player_count > 1 ? "s" : ""}
                  </span>
                  <span>
                    {team.milestones.length} jalon{team.milestones.length > 1 ? "s" : ""}
                  </span>
                  {!team.is_visible && <span className="status-chip">Masquée</span>}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Button asChild variant="ghost" size="sm">
                <Link to={`/admin/equipes/${team.id}`}>
                  <Pencil />
                  Modifier
                </Link>
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Supprimer « ${team.name} »`} onClick={() => setToDelete(team)}>
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <ConfirmDelete
        title={toDelete?.name ?? null}
        question="Supprimer cette équipe ?"
        consequence="sera supprimée définitivement, avec sa chronologie. Ses joueurs sont conservés, sans équipe. Pour la retirer seulement du site, masque-la."
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          await adminDeleteTeam(toDelete.id);
          notify("Équipe supprimée.");
          reload();
        }}
      />
    </section>
  );
}
