import { useId, type ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import { cn } from "@/lib/utils";

/**
 * Petite pastille « ? » qui explique un réglage au survol (et au focus clavier, donc aussi au toucher).
 * À réserver aux endroits où le libellé seul ne suffit pas : pas de pastille sur ce qui se comprend du premier coup.
 * Le texte est lu par les lecteurs d'écran (`aria-describedby`) ; `align="end"` ouvre la bulle vers la gauche
 * quand la pastille est au bord droit d'un bloc. À placer HORS d'un `<label>` (un bouton y serait imbriqué).
 */
export function InfoTip({
  children,
  label,
  align = "start",
  className,
}: {
  children: ReactNode;
  /** Nom accessible du bouton (« Aide » / « Help » par défaut). */
  label?: string;
  align?: "start" | "end";
  className?: string;
}) {
  const id = useId();
  const { t } = useI18n();
  return (
    <span className={cn("info-tip", className)} data-align={align}>
      <button type="button" className="info-tip-btn" aria-label={label ?? t.help} aria-describedby={id}>
        <CircleHelp aria-hidden="true" />
      </button>
      <span role="tooltip" id={id} className="info-tip-bubble">
        {children}
      </span>
    </span>
  );
}
