import {
  Briefcase,
  ChartNoAxesCombined,
  GraduationCap,
  HandHelping,
  MessagesSquare,
  PenTool,
  Sparkles,
  Swords,
  Video,
  type LucideIcon,
} from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { ROLE_KEYS, type RoleKey } from "@/data/recruitment";
import { cn } from "@/lib/utils";

/** Une icône par rôle, purement décoratives (le rôle est toujours écrit en toutes lettres à côté). */
const ICON: Record<RoleKey, LucideIcon> = {
  player: Swords,
  coach: GraduationCap,
  analyst: ChartNoAxesCombined,
  manager: Briefcase,
  staff: HandHelping,
  community_manager: MessagesSquare,
  creator: Video,
  design_video: PenTool,
  other: Sparkles,
};

/**
 * Choix du rôle visé, en cartes. Ce sont de vrais boutons radio (navigation aux flèches,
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
    <fieldset aria-describedby={error ? "role-message" : undefined}>
      <legend className="sr-only">{t.recruitment.rolesTitle}</legend>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {ROLE_KEYS.map((key, index) => {
          const selected = value === key;
          const role = t.recruitment.roles[key];
          const Icon = ICON[key];
          return (
            <label key={key} className="role-card relative block cursor-pointer" data-selected={selected}>
              <input
                type="radio"
                name="role_sought"
                value={key}
                checked={selected}
                onChange={() => onChange(key)}
                // Le premier bouton reçoit le focus quand une erreur pointe ce groupe (cf. Recruitment.tsx).
                id={index === 0 ? "role" : undefined}
                className="peer sr-only"
              />
              <span
                className={cn(
                  "flex h-full items-start gap-4 border bg-background p-4 transition-colors duration-200",
                  "hover:border-foreground/40 peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
                  selected ? "border-primary bg-secondary" : "border-border",
                  error && !selected && "border-primary/50",
                )}
              >
                <span aria-hidden="true" className="role-icon">
                  <Icon className="size-5" strokeWidth={1.75} />
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-xl leading-none">{role.label}</span>
                  <span className="mt-2 block text-xs leading-relaxed text-muted-foreground">{role.description}</span>
                </span>
              </span>
            </label>
          );
        })}
      </div>
      {error && (
        <p id="role-message" role="alert" className="mt-3 text-xs text-primary">
          {error}
        </p>
      )}
    </fieldset>
  );
}
