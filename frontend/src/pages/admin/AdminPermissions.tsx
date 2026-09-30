import { useMemo, useState } from "react";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { inputClass } from "@/components/admin/Field";
import { Button } from "@/components/ui/button";
import { adminListRoles, adminSetRoles, type AdminUser } from "@/data/adminUsers";
import { useAuth } from "@/contexts/AppProviders";
import { useAsync } from "@/hooks/useAsync";

/*
  Page Permissions (administrateurs seulement) : qui a quel rôle. Les rôles sont des
  préréglages définis côté backend (app/core/permissions.py) ; le statut d'administrateur,
  lui, n'est pas modifiable d'ici (ADMIN_DISCORD_IDS ou base). Une personne apparaît dans
  la liste après sa première connexion au site.
*/
export function AdminPermissions() {
  const { data, error, loading, reload } = useAsync(adminListRoles, []);
  const { user: me } = useAuth();
  const { notify } = useToast();
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, string[]>>({});

  const users = useMemo(() => data?.users ?? [], [data]);
  const shown = users.filter((u) => u.display_name.toLowerCase().includes(query.trim().toLowerCase()));

  async function toggle(target: AdminUser, role: string, checked: boolean) {
    const current = overrides[target.id] ?? target.admin_roles;
    const next = checked ? [...current, role] : current.filter((key) => key !== role);
    setSaving(target.id);
    try {
      const saved = await adminSetRoles(target.id, next);
      setOverrides((previous) => ({ ...previous, [target.id]: saved.admin_roles }));
      notify(`Rôles de ${target.display_name} mis à jour.`);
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
        Chaque rôle ouvre certaines rubriques de l’administration. Les administrateurs ont tout et ne peuvent pas être
        modifiés ici. Une personne doit s’être connectée au moins une fois pour figurer dans la liste.
      </p>

      {data && (
        <dl className="mt-6 grid gap-3 sm:grid-cols-3">
          {data.roles.map((role) => (
            <div key={role.key} className="border border-border p-3">
              <dt className="font-display text-lg">{role.label}</dt>
              <dd className="mt-1 text-xs text-muted-foreground">{role.description}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-8">
        <label className="sr-only" htmlFor="perm-search">
          Rechercher un compte
        </label>
        <input
          id="perm-search"
          type="search"
          placeholder="Rechercher un compte…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className={inputClass}
        />
      </div>

      {loading && (
        <p role="status" className="py-10 text-center text-sm text-muted-foreground">
          Chargement…
        </p>
      )}
      {error && (
        <div role="alert" className="mt-6 border border-border p-6 text-center">
          <p>Impossible de charger les comptes ({error.message}).</p>
          <Button variant="outline" className="mt-4" onClick={reload}>
            Réessayer
          </Button>
        </div>
      )}
      {data && shown.length === 0 && <p className="py-14 text-center text-muted-foreground">Aucun compte trouvé.</p>}

      <ul className="mt-2 divide-y divide-border">
        {shown.map((target) => {
          const roles = overrides[target.id] ?? target.admin_roles;
          return (
            <li key={target.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div className="min-w-0">
                <p className="truncate font-display text-xl">
                  {target.display_name}
                  {target.id === me?.id && <span className="ml-2 text-xs text-muted-foreground">(toi)</span>}
                </p>
                {target.is_admin && <span className="status-chip mt-1 inline-block">Administrateur</span>}
              </div>
              {target.is_admin ? (
                <p className="text-xs text-muted-foreground">Toutes les rubriques</p>
              ) : (
                <fieldset className="flex flex-wrap gap-x-5 gap-y-2" disabled={saving === target.id}>
                  <legend className="sr-only">Rôles de {target.display_name}</legend>
                  {data?.roles.map((role) => (
                    <label key={role.key} className="inline-flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={roles.includes(role.key)}
                        onChange={(event) => void toggle(target, role.key, event.target.checked)}
                      />
                      {role.label}
                    </label>
                  ))}
                </fieldset>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
