import { useMemo, useState } from "react";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { inputClass } from "@/components/admin/Field";
import { Button } from "@/components/ui/button";
import { adminListRoles, adminSetPlayerRoles, adminSetRoles, type Role } from "@/data/adminUsers";
import { useAuth } from "@/contexts/AppProviders";
import { useAsync } from "@/hooks/useAsync";

/*
  Page Permissions (administrateurs seulement) : qui a quel rôle. Les rôles sont des
  préréglages définis côté backend (app/core/permissions.py) ; le statut d'administrateur,
  lui, n'est pas modifiable d'ici (ADMIN_DISCORD_IDS ou base).
  Deux listes : les comptes du site (connectés au moins une fois) et les fiches joueur
  liées à un Discord — on peut nommer quelqu'un via sa fiche avant même sa première
  connexion, le rôle s'applique alors dès qu'il se connecte.
*/
function RoleBoxes({
  name,
  roles,
  current,
  disabled,
  onToggle,
}: {
  name: string;
  roles: Role[];
  current: string[];
  disabled: boolean;
  onToggle: (role: string, checked: boolean) => void;
}) {
  return (
    <fieldset className="flex flex-wrap gap-x-5 gap-y-2" disabled={disabled}>
      <legend className="sr-only">Rôles de {name}</legend>
      {roles.map((role) => (
        <label key={role.key} className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={current.includes(role.key)} onChange={(e) => onToggle(role.key, e.target.checked)} />
          {role.label}
        </label>
      ))}
    </fieldset>
  );
}

export function AdminPermissions() {
  const { data, error, loading, reload } = useAsync(adminListRoles, []);
  const { user: me } = useAuth();
  const { notify } = useToast();
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, string[]>>({});

  const needle = query.trim().toLowerCase();
  const users = useMemo(
    () => (data?.users ?? []).filter((u) => u.display_name.toLowerCase().includes(needle)),
    [data, needle],
  );
  const players = useMemo(
    () => (data?.players ?? []).filter((p) => p.handle.toLowerCase().includes(needle)),
    [data, needle],
  );

  /** Coche/décoche un rôle ; `key` distingue un compte d'une fiche (mêmes identifiants possibles). */
  async function toggle(
    key: string,
    label: string,
    current: string[],
    role: string,
    checked: boolean,
    save: (roles: string[]) => Promise<{ admin_roles: string[] }>,
  ) {
    const next = checked ? [...current, role] : current.filter((r) => r !== role);
    setSaving(key);
    try {
      const saved = await save(next);
      setOverrides((previous) => ({ ...previous, [key]: saved.admin_roles }));
      notify(`Rôles de ${label} mis à jour.`);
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
        modifiés ici. Tu peux nommer un membre via son compte du site ou via sa fiche joueur liée à Discord.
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
          Rechercher
        </label>
        <input
          id="perm-search"
          type="search"
          placeholder="Rechercher un compte ou un joueur…"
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

      {data && (
        <>
          <h2 className="mt-10 font-display text-2xl">Fiches joueur liées à Discord</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Le rôle s’applique dès la connexion de la personne au site avec ce Discord. Le manager d’équipe gère
            l’équipe de sa fiche.
          </p>
          {players.length === 0 && <p className="py-8 text-center text-muted-foreground">Aucune fiche trouvée.</p>}
          <ul className="mt-2 divide-y divide-border">
            {players.map((player) => {
              const key = `p:${player.id}`;
              return (
                <li key={player.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div className="min-w-0">
                    <p className="truncate font-display text-xl">{player.handle}</p>
                    <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                      <span>{player.team_name ?? "Sans équipe"}</span>
                      <span>{player.has_account ? "Compte du site créé" : "Ne s’est pas encore connecté"}</span>
                    </p>
                  </div>
                  <RoleBoxes
                    name={player.handle}
                    roles={data.roles}
                    current={overrides[key] ?? player.admin_roles}
                    disabled={saving === key}
                    onToggle={(role, checked) =>
                      void toggle(key, player.handle, overrides[key] ?? player.admin_roles, role, checked, (roles) =>
                        adminSetPlayerRoles(player.id, roles),
                      )
                    }
                  />
                </li>
              );
            })}
          </ul>

          <h2 className="mt-10 font-display text-2xl">Comptes du site</h2>
          {users.length === 0 && <p className="py-8 text-center text-muted-foreground">Aucun compte trouvé.</p>}
          <ul className="mt-2 divide-y divide-border">
            {users.map((target) => {
              const key = `u:${target.id}`;
              const current = overrides[key] ?? target.admin_roles;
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
                    <RoleBoxes
                      name={target.display_name}
                      roles={data.roles}
                      current={current}
                      disabled={saving === key}
                      onToggle={(role, checked) =>
                        void toggle(key, target.display_name, current, role, checked, (roles) =>
                          adminSetRoles(target.id, roles),
                        )
                      }
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
