import { useI18n } from "@/contexts/AppProviders";
import { cn } from "@/lib/utils";

/**
 * Coche « certifié par Le Cercle » (`players.is_approved`, cochée en administration) :
 * un sceau d'encre, cercle rouge et trait de pinceau, dans l'esprit des coches de réseaux
 * sociaux mais à la DA du site. L'infobulle est en CSS (`.certified-badge`) pour apparaître
 * aussi au focus clavier, et le libellé reste lu par les lecteurs d'écran.
 */
export function CertifiedBadge({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <span
      className={cn("certified-badge", className)}
      role="img"
      aria-label={t.teams.certified}
      data-tip={t.teams.certified}
      tabIndex={0}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="9" />
        <path d="M5.6 10.4c1.3 1 2.2 2 3 3.2 1.6-3.2 3.6-5.4 6.1-7.1" />
      </svg>
    </span>
  );
}
