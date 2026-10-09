import { useEffect, useState } from "react";
import { Check, UserPlus } from "lucide-react";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { inputClass } from "@/components/admin/Field";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import {
  adminListRoles,
  adminSearchPeople,
  adminSetPersonAdmin,
  adminSetPersonRoles,
  type Person,
} from "@/data/adminUsers";
import { useAsync } from "@/hooks/useAsync";
import { cn } from "@/lib/utils";

/*
  Page Permissions (administrateurs seulement). Une personne = un Discord : compte du site
  et fiche joueur sont réunis, les rôles vivent sur la fiche (créée au besoin, invisible du
  site public). La liste ne montre que les personnes qui ont DÉJÀ des droits ; pour en
  nommer une autre, on la cherche par pseudo puis on l'ajoute, comme un contact, avant de
  cocher ses rôles. Les rôles sont des préréglages définis côté backend
  (app/core/permissions.py). Le statut d'administrateur se donne d'ici aussi, mais seulement
  aux administrateurs principaux (Discord dans ADMIN_DISCORD_IDS), qui ne sont pas révocables.
  Tout s'applique sans reconnexion : le site relit la session de la personne régulièrement.
*/
type Filter = "all" | "admin" | string;

export function AdminPermissions() {
  const { data, error, loading, reload } = useAsync(adminListRoles, []);
  const { notify } = useToast();
  const [rows, setRows] = useState<Person[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [saving, setSaving] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (data) setRows(data.people);
  }, [data]);

  // Recherche « ajouter un contact » : déclenchée après une courte pause de frappe.
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setResults([]);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = setTimeout(() => {
      adminSearchPeople(text)
        .then((found) => active && setResults(found))
        .catch(() => active && setResults([]))
        .finally(() => active && setSearching(false));
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const roles = data?.roles ?? [];
  const canManageAdmins = data?.can_manage_admins ?? false;
  const matches = (person: Person, key: Filter) =>
    key === "all" ? true : key === "admin" ? person.is_admin : person.roles.includes(key);
  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: "Tous" },
    { key: "admin", label: "Administrateurs" },
    ...roles.map((role) => ({ key: role.key, label: role.label })),
  ];
  const visible = rows.filter((person) => matches(person, filter));
  const listed = new Set(rows.map((person) => person.discord_id));

  function add(person: Person) {
    setRows((previous) => [person, ...previous]);
    setQuery("");
    setResults([]);
    setFilter("all");
  }

  async function toggleAdmin(person: Person, checked: boolean) {
    setSaving(person.discord_id);
    try {
      const saved = await adminSetPersonAdmin(person.discord_id, checked);
      setRows((previous) => previous.map((row) => (row.discord_id === saved.discord_id ? saved : row)));
      notify(checked ? `${saved.name} est maintenant administrateur.` : `${saved.name} n’est plus administrateur.`);
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Enregistrement impossible.", "error");
    } finally {
      setSaving(null);
    }
  }

  async function toggle(person: Person, role: string, checked: boolean) {
    const next = checked ? [...person.roles, role] : person.roles.filter((key) => key !== role);
    setSaving(person.discord_id);
    try {
      const saved = await adminSetPersonRoles(person.discord_id, next);
      setRows((previous) => previous.map((row) => (row.discord_id === saved.discord_id ? saved : row)));
      notify(`Rôles de ${saved.name} mis à jour.`);
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Enregistrement impossible.", "error");
    } finally {
      setSaving(null);
    }
  }

  return (
    <section>
      <header>
        <h1 className="font-display text-4xl">Permissions</h1>
        <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
      </header>

      <p className="mt-6 max-w-2xl text-sm text-muted-foreground">
        Chaque rôle ouvre certaines rubriques de l’administration ; les administrateurs ont accès à tout. Pour donner
        des droits à quelqu’un, cherche son pseudo, ajoute-le, puis coche ses rôles : ils s’appliquent aussitôt, sans
        reconnexion.
        {!canManageAdmins && " Seuls les administrateurs principaux peuvent nommer d’autres administrateurs."}
      </p>

      {roles.length > 0 && (
        <dl className="mt-6 grid gap-3 sm:grid-cols-3">
          {roles.map((role) => (
            <div key={role.key} className="border border-border p-3">
              <dt className="font-display text-lg">{role.label}</dt>
              <dd className="mt-1 text-xs text-muted-foreground">{role.description}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="relative mt-8">
        <label className="sr-only" htmlFor="perm-search">
          Ajouter quelqu’un
        </label>
        <input
          id="perm-search"
          type="search"
          autoComplete="off"
          placeholder="Ajouter quelqu’un : rechercher un pseudo…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className={inputClass}
        />
        {query.trim().length >= 2 && (
          <ul className="mt-1 divide-y divide-border border border-border bg-background" aria-live="polite">
            {searching && <li className="px-3 py-2 text-sm text-muted-foreground">Recherche…</li>}
            {!searching && results.length === 0 && (
              <li className="px-3 py-2 text-sm text-muted-foreground">
                Personne ne correspond. La personne doit avoir lié un compte Riot ou s’être connectée au site.
              </li>
            )}
            {results.map((person) => (
              <li key={person.discord_id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 truncate text-sm">
                  {person.name}
                  <span className="ml-2 text-xs text-muted-foreground">{person.team_name ?? "Sans équipe"}</span>
                </span>
                {listed.has(person.discord_id) ? (
                  <span className="text-xs text-muted-foreground">Déjà dans la liste</span>
                ) : (
                  <Button type="button" variant="outline" size="sm" onClick={() => add(person)}>
                    <UserPlus />
                    Ajouter
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-8 flex flex-wrap gap-1 border-b border-border" role="group" aria-label="Filtrer par rôle">
        {filters.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:font-medium aria-pressed:text-foreground"
          >
            {label} <span className="tabular-nums text-xs">({rows.filter((person) => matches(person, key)).length})</span>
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
          <p>Impossible de charger les permissions ({error.message}).</p>
          <Button variant="outline" className="mt-4" onClick={reload}>
            Réessayer
          </Button>
        </div>
      )}
      {data && visible.length === 0 && (
        <p className="py-14 text-center text-muted-foreground">Personne dans cette catégorie.</p>
      )}

      <ul className="divide-y divide-border">
        {visible.map((person) => (
          <li key={person.discord_id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="min-w-0">
              <p className="truncate font-display text-xl">
                {person.name}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {person.is_admin && (
                  <span className="status-chip">{person.is_root ? "Administrateur principal" : "Administrateur"}</span>
                )}
                <span>{person.team_name ?? "Sans équipe"}</span>
                <span className={cn(!person.has_account && "italic")}>
                  {person.has_account ? "Compte du site" : "Pas encore connecté"}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {person.is_admin ? (
                <p className="text-xs text-muted-foreground">Toutes les rubriques</p>
              ) : (
                <fieldset className="flex flex-wrap gap-x-5 gap-y-2" disabled={saving === person.discord_id}>
                  <legend className="sr-only">Rôles de {person.name}</legend>
                  {roles.map((role) => (
                    <label key={role.key} className="inline-flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={person.roles.includes(role.key)}
                        onChange={(event) => void toggle(person, role.key, event.target.checked)}
                      />
                      {role.label}
                    </label>
                  ))}
                </fieldset>
              )}
              {person.is_root ? (
                <span
                  className="inline-flex items-center gap-2 text-sm font-medium"
                  title="Administrateur principal : défini dans la configuration du serveur, non modifiable ici."
                >
                  <Check className="size-4 text-primary" aria-hidden="true" />
                  Administrateur principal
                </span>
              ) : (
                canManageAdmins && (
                  <span className="inline-flex items-center gap-1.5">
                    <label className="inline-flex items-center gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        checked={person.is_admin}
                        disabled={saving === person.discord_id}
                        onChange={(event) => void toggleAdmin(person, event.target.checked)}
                      />
                      Administrateur
                    </label>
                    <InfoTip align="end" label={`Aide : administrateur (${person.name})`}>
                      Accès à toutes les rubriques, sans passer par les rôles.
                      {!person.has_account && " Cette personne ne s’est pas encore connectée : le statut s’appliquera à sa première connexion."}
                    </InfoTip>
                  </span>
                )
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
