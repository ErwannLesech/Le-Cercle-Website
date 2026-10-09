import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { inputClass } from "@/components/admin/Field";
import { BrushUnderline } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import {
  ACTION_LABEL,
  ACTOR_ROLE_LABEL,
  adminListAudit,
  ENTITY_LABEL,
  FIELD_LABEL,
  type AuditEntry,
} from "@/data/audit";
import { useAsync } from "@/hooks/useAsync";
import { cn } from "@/lib/utils";

/*
  Journal d'audit (administrateurs seulement) : qui a changé quoi, avec le texte avant/après,
  pour la modération (cf. backend/app/services/audit.py et docs/journal-audit.md). Lecture
  seule. La recherche porte aussi sur le texte modifié : un mot précis se retrouve tout de
  suite. Les lignes sont purgées automatiquement passé la durée de conservation (RGPD).
*/
const dateTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });

function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "oui" : "non";
  if (Array.isArray(value)) return value.length ? value.map(show).join(", ") : "-";
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return entries.length ? entries.map(([key, item]) => `${key} : ${show(item)}`).join(" · ") : "-";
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
                {show(avant)}
              </span>
            )}
            {hasBefore && hasAfter && (
              <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-label="devient" />
            )}
            {hasAfter && (
              <span className="min-w-0 max-w-full whitespace-pre-wrap break-words font-medium">{show(apres)}</span>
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
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useAsync(
    () => adminListAudit({ q, entityType, action, page }),
    [q, entityType, action, page],
  );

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

      <div className="mt-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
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
        <select
          aria-label="Filtrer par type d’élément"
          value={entityType}
          onChange={(event) => {
            setEntityType(event.target.value);
            setPage(1);
          }}
          className={cn(inputClass, "h-10 w-auto")}
        >
          <option value="">Tous les éléments</option>
          {Object.entries(ENTITY_LABEL).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrer par action"
          value={action}
          onChange={(event) => {
            setAction(event.target.value);
            setPage(1);
          }}
          className={cn(inputClass, "h-10 w-auto")}
        >
          <option value="">Toutes les actions</option>
          {Object.entries(ACTION_LABEL).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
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
          {q || entityType || action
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
