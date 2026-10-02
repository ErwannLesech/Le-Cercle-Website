import { useI18n } from "@/contexts/AppProviders";
import { ROLE_KEYS, type RoleKey } from "@/data/recruitment";

/**
 * Choix du rôle visé, en cartes (kit : `.roles` / `.role`). Ce sont de vrais boutons radio (navigation aux flèches,
 * lecteurs d'écran) : l'entrée est masquée visuellement et la carte reprend son état.
 */
export function RolePicker({
  value,
  onChange,
  error,
}: {
  value: RoleKey | null;
  onChange: (role: RoleKey) => void;
  error?: string;
}) {
  const { t } = useI18n();
  return (
    <fieldset aria-describedby={error ? "role-message" : undefined} className="role-set">
      <legend className="sr-only">{t.recruitment.rolesTitle}</legend>
      <div className="roles">
        {ROLE_KEYS.map((key, index) => {
          const selected = value === key;
          const role = t.recruitment.roles[key];
          return (
            <label key={key} className="role" data-selected={selected} data-invalid={Boolean(error) && !selected}>
              <input
                type="radio"
                name="role_sought"
                value={key}
                checked={selected}
                onChange={() => onChange(key)}
                // Le premier bouton reçoit le focus quand une erreur pointe ce groupe (cf. Recruitment.tsx).
                id={index === 0 ? "role" : undefined}
                className="sr-only"
              />
              <b>{role.label}</b>
              <small>{role.description}</small>
            </label>
          );
        })}
      </div>
      {error && (
        <p id="role-message" role="alert" className="field-error">
          {error}
        </p>
      )}
    </fieldset>
  );
}
