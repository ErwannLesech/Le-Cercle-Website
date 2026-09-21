import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { useToast } from "@/components/feedback/Toast";
import { CreatorAvatar } from "@/components/creators/CreatorCards";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { adminDeleteCreator, adminListCreators, type CreatorAdmin } from "@/data/creators";
import { useAsync } from "@/hooks/useAsync";

type Filter = "all" | "live" | "hidden" | "untracked";

const FILTER_LABEL: Record<Filter, string> = {
  all: "Tous",
  live: "En direct",
  hidden: "Masqués",
  untracked: "Sans suivi Twitch",
};

const MATCHES: Record<Filter, (creator: CreatorAdmin) => boolean> = {
  all: () => true,
  live: (creator) => creator.is_live,
  hidden: (creator) => !creator.is_visible,
  untracked: (creator) => !creator.twitch_tracking,
};

const FILTERS = Object.keys(FILTER_LABEL) as Filter[];

export function AdminCreators() {
  const { data, error, loading, reload } = useAsync(adminListCreators, []);
  const { notify } = useToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [toDelete, setToDelete] = useState<CreatorAdmin | null>(null);

  const rows = useMemo(() => data ?? [], [data]);
  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((key) => [key, rows.filter(MATCHES[key]).length])) as Record<Filter, number>,
    [rows],
  );
  const visible = rows.filter(MATCHES[filter]);

  return (
    <section>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl">Créateurs</h1>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link to="/createurs" target="_blank" rel="noopener">
              Voir sur le site
              <ExternalLink />
            </Link>
          </Button>
          {/* `!` : cf. PartnerFeature (`a { color: inherit }` dans theme.css). */}
          <Button asChild className="text-primary-foreground!">
            <Link to="/admin/createurs/nouveau">
              <Plus />
              Nouveau créateur
            </Link>
          </Button>
        </div>
      </header>

      {counts.untracked > 0 && (
        <p className="mt-6 border border-border bg-secondary p-3 text-sm">
          {counts.untracked} chaîne{counts.untracked > 1 ? "s ne sont" : " n’est"} pas suivie{counts.untracked > 1 ? "s" : ""} par Twitch :
          le badge « En direct » ne se met pas à jour tout seul (à basculer à la main depuis la fiche). Cause probable :
          Twitch n’est pas encore configuré sur ce serveur.
        </p>
      )}

      <div className="mt-8 flex flex-wrap gap-1 border-b border-border" role="group" aria-label="Filtrer les créateurs">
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

      {loading && (
        <p role="status" className="py-10 text-center text-sm text-muted-foreground">
          Chargement…
        </p>
      )}
      {error && (
        <div role="alert" className="mt-6 border border-border p-6 text-center">
          <p>Impossible de charger les créateurs ({error.message}).</p>
          <Button variant="outline" className="mt-4" onClick={reload}>
            Réessayer
          </Button>
        </div>
      )}
      {data && visible.length === 0 && (
        <p className="py-14 text-center text-muted-foreground">
          {rows.length === 0 ? "Aucun créateur pour l’instant. Ajoute le premier !" : "Aucun créateur dans cette catégorie."}
        </p>
      )}

      <ul className="divide-y divide-border">
        {visible.map((creator) => (
          <li key={creator.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="flex min-w-0 items-center gap-4">
              <CreatorAvatar creator={creator} className="size-12 text-sm" />
              <div className="min-w-0">
                <Link
                  to={`/admin/createurs/${creator.id}`}
                  className="block truncate font-display text-xl hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {creator.handle}
                </Link>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                  <span>twitch.tv/{creator.twitch_login}</span>
                  {creator.is_live && <span className="status-chip status-open">En direct</span>}
                  {!creator.is_visible && <span className="status-chip">Masqué</span>}
                  {!creator.twitch_tracking && <span className="status-chip">Sans suivi Twitch</span>}
                  {creator.role && <span>{creator.role}</span>}
                  {creator.game && <span>{creator.game}</span>}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Button asChild variant="ghost" size="sm">
                <Link to={`/admin/createurs/${creator.id}`}>
                  <Pencil />
                  Modifier
                </Link>
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Supprimer « ${creator.handle} »`} onClick={() => setToDelete(creator)}>
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <ConfirmDelete
        title={toDelete?.handle ?? null}
        question="Supprimer ce créateur ?"
        consequence="sera supprimé définitivement, sans possibilité de le récupérer, et sa chaîne ne sera plus suivie sur Twitch. Pour le retirer seulement du site, masque-le."
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          await adminDeleteCreator(toDelete.id);
          notify("Créateur supprimé.");
          reload();
        }}
      />
    </section>
  );
}
