import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { StatusChip } from "@/components/admin/StatusChip";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import {
  adminDeletePost,
  adminListPosts,
  postStatus,
  STATUS_LABEL,
  type PostAdmin,
  type PostStatus,
} from "@/data/posts";
import { useAsync } from "@/hooks/useAsync";
import { formatDate } from "@/lib/format";

type Filter = "all" | PostStatus;

export function AdminPosts() {
  const { data, error, loading, reload } = useAsync(adminListPosts, []);
  const { notify } = useToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [toDelete, setToDelete] = useState<PostAdmin | null>(null);

  const rows = useMemo(() => (data ?? []).map((post) => ({ post, status: postStatus(post) })), [data]);
  const counts = useMemo(() => {
    const result: Record<Filter, number> = { all: rows.length, draft: 0, scheduled: 0, published: 0, pending: 0, rejected: 0 };
    for (const { status } of rows) result[status] += 1;
    return result;
  }, [rows]);
  const visible = rows.filter(({ status }) => filter === "all" || status === filter);

  // « À confirmer » : les actualités de la communauté qui attendent la modération (en tête de liste).
  const filters: Filter[] = ["all", "pending", "published", "scheduled", "draft", "rejected"];
  const filterLabel = (key: Filter) => (key === "all" ? "Toutes" : STATUS_LABEL[key]);

  return (
    <section>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl">Actualités</h1>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <Button asChild>
          <Link to="/admin/actualites/nouveau">
            <Plus />
            Nouvelle actualité
          </Link>
        </Button>
      </header>

      <div className="mt-8 flex flex-wrap gap-1 border-b border-border" role="group" aria-label="Filtrer par statut">
        {filters
          .filter((key) => key !== "rejected" || counts.rejected > 0 || filter === "rejected")
          .map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:font-medium aria-pressed:text-foreground"
          >
            {filterLabel(key)} <span className="tabular-nums text-xs">({counts[key]})</span>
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
          <p>Impossible de charger les actualités ({error.message}).</p>
          <Button variant="outline" className="mt-4" onClick={reload}>
            Réessayer
          </Button>
        </div>
      )}
      {data && visible.length === 0 && (
        <p className="py-14 text-center text-muted-foreground">
          {rows.length === 0 ? "Aucune actualité pour l’instant. Crée la première !" : "Aucune actualité dans ce statut."}
        </p>
      )}

      <ul className="divide-y divide-border">
        {visible.map(({ post, status }) => (
          <li key={post.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="min-w-0">
              <Link
                to={`/admin/actualites/${post.id}`}
                className="block truncate font-display text-xl hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {post.title}
              </Link>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                <StatusChip status={status} />
                {post.source === "community" && <span className="status-chip">Communauté</span>}
                <span className="inline-flex items-center gap-1">
                  {post.format === "video" && <Play className="size-3 fill-current" />}
                  {post.format === "video" ? "Vidéo" : "Article"}
                </span>
                {post.category && <span>{post.category}</span>}
                <span className="tabular-nums">
                  {post.published_at ? formatDate(post.published_at) : `Modifié le ${formatDate(post.updated_at)}`}
                </span>
                {post.author && <span>par {post.author}</span>}
                {post.rating_count > 0 && post.rating_average !== null && (
                  <span className="tabular-nums">
                    ★ {post.rating_average.toFixed(1)} ({post.rating_count})
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Button asChild variant="ghost" size="sm">
                <Link to={`/admin/actualites/${post.id}`}>
                  <Pencil />
                  {status === "pending" ? "Examiner" : "Modifier"}
                </Link>
              </Button>
              {status === "published" && (
                <Button asChild variant="ghost" size="icon" aria-label={`Voir « ${post.title} » sur le site`}>
                  <Link to={`/actualites/${post.slug}`} target="_blank" rel="noopener">
                    <ExternalLink />
                  </Link>
                </Button>
              )}
              <Button variant="ghost" size="icon" aria-label={`Supprimer « ${post.title} »`} onClick={() => setToDelete(post)}>
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <ConfirmDelete
        title={toDelete?.title ?? null}
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          await adminDeletePost(toDelete.id);
          notify("Actualité supprimée.");
          reload();
        }}
      />
    </section>
  );
}
