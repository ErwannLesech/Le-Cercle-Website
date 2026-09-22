import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { adminDeleteEvent, adminListEvents, TYPE_LABEL, type EventAdminSummary } from "@/data/events";
import { useAsync } from "@/hooks/useAsync";
import { formatEventWhen } from "@/lib/format";
import { cn } from "@/lib/utils";

type Filter = "all" | "ongoing" | "upcoming" | "past" | "draft" | "cancelled";

const FILTER_LABEL: Record<Filter, string> = {
  all: "Tous",
  ongoing: "En cours",
  upcoming: "À venir",
  past: "Terminés",
  draft: "Brouillons",
  cancelled: "Annulés",
};

const MATCHES: Record<Filter, (event: EventAdminSummary) => boolean> = {
  all: () => true,
  ongoing: (e) => e.phase === "ongoing" && !e.is_cancelled && e.published_at !== null,
  upcoming: (e) => e.phase === "upcoming" && !e.is_cancelled && e.published_at !== null,
  past: (e) => e.phase === "past" && !e.is_cancelled && e.published_at !== null,
  draft: (e) => e.published_at === null,
  cancelled: (e) => e.is_cancelled,
};

const FILTERS = Object.keys(FILTER_LABEL) as Filter[];

const PHASE_LABEL = { ongoing: "En cours", upcoming: "À venir", past: "Terminé" } as const;

export function AdminEvents() {
  const { data, error, loading, reload } = useAsync(adminListEvents, []);
  const { notify } = useToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [toDelete, setToDelete] = useState<EventAdminSummary | null>(null);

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
          <h1 className="font-display text-4xl">Événements</h1>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link to="/events" target="_blank" rel="noopener">
              Voir sur le site
              <ExternalLink />
            </Link>
          </Button>
          {/* `!` : cf. PartnerFeature (`a { color: inherit }` dans theme.css). */}
          <Button asChild className="text-primary-foreground!">
            <Link to="/admin/evenements/nouveau">
              <Plus />
              Nouvel événement
            </Link>
          </Button>
        </div>
      </header>

      <div className="mt-8 flex flex-wrap gap-1 border-b border-border" role="group" aria-label="Filtrer les événements">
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
          <p>Impossible de charger les événements ({error.message}).</p>
          <Button variant="outline" className="mt-4" onClick={reload}>
            Réessayer
          </Button>
        </div>
      )}
      {data && visible.length === 0 && (
        <p className="py-14 text-center text-muted-foreground">
          {rows.length === 0 ? "Aucun événement pour l’instant. Crée le premier !" : "Aucun événement dans cette catégorie."}
        </p>
      )}

      <ul className="divide-y divide-border">
        {visible.map((event) => (
          <li key={event.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="min-w-0">
              <Link
                to={`/admin/evenements/${event.id}`}
                className="block truncate font-display text-xl hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {event.title}
              </Link>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                <span className="tabular-nums">{formatEventWhen(event.starts_at, event.ends_at, "fr")}</span>
                {event.published_at === null ? (
                  <span className="status-chip">Brouillon</span>
                ) : (
                  <span className={cn("status-chip", event.phase !== "past" && !event.is_cancelled && "status-open")}>
                    {PHASE_LABEL[event.phase]}
                  </span>
                )}
                {event.is_cancelled && <span className="status-chip">Annulé</span>}
                <span>{TYPE_LABEL[event.type]}</span>
                {event.game && <span>{event.game}</span>}
                {event.has_bracket && <span>Bracket</span>}
                {event.has_results && <span>Résultats</span>}
              </div>
            </div>
            <div className="flex items-center gap-1">
              {event.published_at !== null && (
                <Button asChild variant="ghost" size="sm">
                  <Link to={`/events/${event.slug}`} target="_blank" rel="noopener">
                    <ExternalLink />
                    Voir
                  </Link>
                </Button>
              )}
              <Button asChild variant="ghost" size="sm">
                <Link to={`/admin/evenements/${event.id}`}>
                  <Pencil />
                  Modifier
                </Link>
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Supprimer « ${event.title} »`} onClick={() => setToDelete(event)}>
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <ConfirmDelete
        title={toDelete?.title ?? null}
        question="Supprimer cet événement ?"
        consequence="sera supprimé définitivement avec son bracket, ses résultats et ses visuels, sans possibilité de le récupérer. Pour le retirer seulement du site, repasse-le en brouillon."
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          await adminDeleteEvent(toDelete.id);
          notify("Événement supprimé.");
          reload();
        }}
      />
    </section>
  );
}
