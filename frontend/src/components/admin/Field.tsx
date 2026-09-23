import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const inputClass =
  "w-full rounded-md border border-input bg-background px-3 text-sm placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-[invalid=true]:border-primary";

/**
 * Étiquette + champ + aide / erreur. `id` doit être celui du champ enfant.
 * `required` ajoute une étoile rouge : sans elle, le champ est facultatif.
 */
export function Field({
  id,
  label,
  hint,
  error,
  counter,
  required,
  className,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  counter?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-xs font-semibold uppercase tracking-[.1em]">
          {label}
          {required && (
            <span className="text-primary" title="Champ obligatoire">
              {" *"}
              <span className="sr-only">(obligatoire)</span>
            </span>
          )}
        </label>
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
