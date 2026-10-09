import type { ReactNode } from "react";
import { InfoTip } from "@/components/ui/info-tip";
import { useI18n } from "@/contexts/AppProviders";
import { cn } from "@/lib/utils";

export const inputClass =
  "w-full rounded-md border border-input bg-background px-3 text-sm placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-[invalid=true]:border-primary";

/** Aide commune des champs « adresse (slug) » : le terme est technique, le résultat se comprend avec un exemple. */
export const SLUG_TIP =
  "C’est la fin du lien de la page, par exemple /equipes/mon-equipe. Lettres minuscules, chiffres et tirets uniquement.";

/**
 * Étiquette + champ + aide / erreur. `id` doit être celui du champ enfant.
 * `required` ajoute une étoile rouge : sans elle, le champ est facultatif.
 * `tip` ajoute une pastille « ? » à côté du libellé : pour ce que `hint` (toujours visible) alourdirait.
 */
export function Field({
  id,
  label,
  hint,
  tip,
  error,
  counter,
  required,
  className,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  tip?: string;
  error?: string;
  counter?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="inline-flex items-center gap-1.5">
          <label htmlFor={id} className="text-xs font-semibold uppercase tracking-[.1em]">
            {label}
            {required && (
              <span className="text-primary" title="Champ obligatoire">
                {" *"}
                <span className="sr-only">(obligatoire)</span>
              </span>
            )}
          </label>
          {tip && <InfoTip label={`${t.help} : ${label}`}>{tip}</InfoTip>}
        </span>
        {counter && <span className="text-[11px] tabular-nums text-muted-foreground">{counter}</span>}
      </div>
      {children}
      {(error || hint) && (
        <p id={`${id}-message`} className={cn("mt-1.5 text-xs", error ? "text-primary" : "text-muted-foreground")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
