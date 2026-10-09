import type { ReactNode } from "react";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";

/**
 * Case à cocher de l'administration : libellé cliquable, phrase d'aide visible (`hint`, courte) et, au besoin,
 * une pastille « ? » (`tip`) pour le détail. La pastille reste hors du `<label>` : un bouton n'y a pas sa place.
 */
export function CheckField({
  id,
  label,
  checked,
  disabled,
  onChange,
  hint,
  tip,
  strong,
}: {
  id: string;
  label: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
  tip?: string;
  strong?: boolean;
}) {
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className={cn("flex items-center gap-2 text-sm", strong && "font-semibold")}>
          <input
            id={id}
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={(event) => onChange(event.target.checked)}
            className="size-4 accent-[var(--primary)]"
          />
          {label}
        </label>
        {tip && <InfoTip>{tip}</InfoTip>}
      </div>
      {hint && <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
