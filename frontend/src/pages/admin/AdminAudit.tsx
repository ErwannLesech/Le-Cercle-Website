import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { inputClass } from "@/components/admin/Field";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import {
  ACTION_LABEL,
  ACTOR_ROLE_LABEL,
  adminListAudit,
  adminListAuditActors,
  CONTENT_SCOPE,
  ENTITY_LABEL,
  FIELD_LABEL,
  VALUE_LABEL,
  type AuditEntry,
} from "@/data/audit";
import { useAsync } from "@/hooks/useAsync";
import { cn } from "@/lib/utils";

/*
  Journal d'audit (administrateurs seulement) : qui a changé quoi, avec le texte avant/après,
  pour la modération (cf. backend/app/services/audit.py et docs/journal-audit.md). Lecture
  seule. La recherche porte aussi sur le texte modifié : un mot précis se retrouve tout de
  suite. Les filtres (rubrique, personne, action, période) se cumulent. Les lignes sont purgées
  automatiquement passé la durée de conservation (RGPD).
*/
const dateTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
// Champs dont la valeur est un code (type d'événement, niveau de partenariat…) : affichée en clair.
const CODED_FIELDS = new Set(["type", "registration_status", "tier", "format", "review_status"]);
// Au-delà de cette longueur, les éléments d'une liste (lignes de matchs, de phases) vont chacun à la ligne.
const SHORT_ITEM = 24;

function show(value: unknown, field?: string): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "oui" : "non";
  if (Array.isArray(value)) {
    if (!value.length) return "-";
    const items = value.map((item) => show(item, field));
    return items.join(items.some((item) => item.length > SHORT_ITEM) ? "\n" : ", ");
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return entries.length ? entries.map(([key, item]) => `${key} : ${show(item)}`).join(" · ") : "-";
  }
  if (typeof value === "string") {
    if (field && CODED_FIELDS.has(field)) return VALUE_LABEL[value] ?? value;
    if (ISO_DATE_TIME.test(value) && !Number.isNaN(Date.parse(value))) return dateTime.format(new Date(value));
  }
  return String(value);
}

function Changes({ entry }: { entry: AuditEntry }) {
  const rows = Object.entries(entry.changes);
  if (rows.length === 0) return null;
  const hasBefore = entry.action !== "create";
  const hasAfter = entry.action !== "delete";
  return (
    <dl className="mt-3 space-y-2">
      {rows.map(([field, { avant, apres }]) => (
        <div key={field} className="grid gap-1 text-sm sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-3">
          <dt className="text-xs font-semibold uppercase tracking-[.1em] text-muted-foreground">
            {FIELD_LABEL[field] ?? field}
          </dt>
          <dd className="flex min-w-0 flex-wrap items-start gap-x-2 gap-y-1">
            {hasBefore && (
              <span className="min-w-0 max-w-full whitespace-pre-wrap break-words text-muted-foreground line-through decoration-primary/50">
                {show(avant, field)}
              </span>
            )}
            {hasBefore && hasAfter && (
              <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-label="devient" />
            )}
            {hasAfter && (
              <span className="min-w-0 max-w-full whitespace-pre-wrap break-words font-medium">{show(apres, field)}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function AdminAudit() {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [entityType, setEntityType] = useState("");
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useAsync(
    () => adminListAudit({ q, entityType, action, actor, since, until, page }),
    [q, entityType, action, actor, since, until, page],
  );
  const { data: actors } = useAsync(adminListAuditActors, []);
  const filtered = Boolean(q || entityType || action || actor || since || until);

  // Un filtre qui change ramène à la première page.
  const filter = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };
  const reset = () => {
    setText("");
    setQ("");
    setEntityType("");
    setAction("");
    setActor("");
    setSince("");
    setUntil("");
    setPage(1);
  };

  // Recherche lancée après une courte pause de frappe, en revenant à la première page.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [text]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <section>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl">Journal</h1>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <Button variant="outline" onClick={reload}>
          Actualiser
        </Button>
      </header>

      <p className="mt-6 max-w-2xl text-sm text-muted-foreground">
        Les modifications faites dans l’administration et par les joueurs sur leur propre fiche, avec le texte avant
        et après. Réservé aux administrateurs, à des fins de modération.
        {data ? ` Conservé ${data.retention_days} jours, puis effacé automatiquement.` : ""}
      </p>

      <div className="mt-6 space-y-3">
        <label className="sr-only" htmlFor="audit-search">
          Rechercher
        </label>
        <input
          id="audit-search"
          type="search"
          autoComplete="off"
          placeholder="Rechercher un pseudo, un élément ou un mot dans le texte modifié…"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className={cn(inputClass, "h-10")}
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            aria-label="Filtrer par rubrique"
            value={entityType}
            onChange={(event) => filter(setEntityType)(event.target.value)}
            className={cn(inputClass, "h-10")}
          >
            <option value="">Toutes les rubriques</option>
            <option value={CONTENT_SCOPE}>Contenu du site (actualités, événements, partenaires, créateurs)</option>
            {Object.entries(ENTITY_LABEL).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrer par personne"
            value={actor}
            onChange={(event) => filter(setActor)(event.target.value)}
            className={cn(inputClass, "h-10")}
          >
            <option value="">Toutes les personnes</option>
            {(actors ?? []).map((item) => (
              <option key={item.actor_label} value={item.actor_label}>
                {item.actor_label} ({item.count})
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrer par action"
            value={action}
            onChange={(event) => filter(setAction)(event.target.value)}
            className={cn(inputClass, "h-10")}
          >
            <option value="">Toutes les actions</option>
            {Object.entries(ACTION_LABEL).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Du
              <input
                type="date"
                value={since}
                max={until || undefined}
                onChange={(event) => filter(setSince)(event.target.value)}
                className={cn(inputClass, "h-10 min-w-0")}
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              au
              <input
                type="date"
                value={until}
                min={since || undefined}
                onChange={(event) => filter(setUntil)(event.target.value)}
                className={cn(inputClass, "h-10 min-w-0")}
              />
            </label>
          </div>
        </div>
        {filtered && (
          <Button variant="outline" size="sm" onClick={reset}>
            Réinitialiser les filtres
          </Button>
        )}
      </div>

      {loading && (
        <p role="status" className="py-10 text-center text-sm text-muted-foreground">
          Chargement…
        </p>
      )}
      {error && (
        <div role="alert" className="mt-6 border border-border p-6 text-center">
          <p>Impossible de charger le journal ({error.message}).</p>
          <Button variant="outline" className="mt-4" onClick={reload}>
            Réessayer
          </Button>
        </div>
      )}
      {data && data.items.length === 0 && (
        <p className="py-14 text-center text-muted-foreground">
          {filtered
            ? "Aucune entrée ne correspond à ces filtres."
            : "Le journal est vide pour l’instant."}
        </p>
      )}

      <ol className="mt-4 divide-y divide-border">
        {(data?.items ?? []).map((entry) => (
          <li key={entry.id} className="py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="min-w-0 text-sm">
                <strong>{entry.actor_label}</strong>{" "}
                <span className="text-xs text-muted-foreground">
                  ({ACTOR_ROLE_LABEL[entry.actor_role] ?? entry.actor_role})
                </span>{" "}
                - {ACTION_LABEL[entry.action] ?? entry.action} · {ENTITY_LABEL[entry.entity_type] ?? entry.entity_type}
                {entry.entity_label ? <strong> « {entry.entity_label} »</strong> : null}
              </p>
              <time dateTime={entry.created_at} className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {dateTime.format(new Date(entry.created_at))}
              </time>
            </div>
            <Changes entry={entry} />
          </li>
        ))}
      </ol>

      {data && pages > 1 && (
        <nav aria-label="Pagination du journal" className="mt-6 flex items-center justify-center gap-4 text-sm">
          <Button variant="outline" disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>
            Précédent
          </Button>
          <span className="tabular-nums text-muted-foreground">
            Page {page} / {pages} · {data.total} entrées
          </span>
          <Button variant="outline" disabled={page >= pages} onClick={() => setPage((n) => n + 1)}>
            Suivant
          </Button>
        </nav>
      )}
    </section>
  );
}
