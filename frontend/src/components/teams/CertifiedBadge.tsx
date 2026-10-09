import { useI18n } from "@/contexts/AppProviders";
import { cn } from "@/lib/utils";

/**
 * Sceau « certifié par Le Cercle » (`players.is_approved`, cochée en administration) :
 * le logo du Cercle (le « C » en serpent, teinté à l'encre du thème par un masque CSS) avec un
 * trait de pinceau rouge dans son ouverture, comme une coche de réseau social mais à la DA du
 * site. L'infobulle est en CSS (`.certified-badge`) pour apparaître aussi au focus clavier, et le
 * libellé reste lu par les lecteurs d'écran.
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
      <i className="certified-badge-logo" aria-hidden="true" />
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M3.5 10.8c1.9 1.4 3.2 2.9 4.4 4.7 2.3-4.6 5.2-7.8 8.8-10.2" />
      </svg>
    </span>
  );
}
