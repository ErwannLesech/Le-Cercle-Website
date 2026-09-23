import { Link } from "react-router-dom";

/*
  Logo historique du Cercle (le « C » en serpent). Deux versions transparentes,
  affichées selon le thème (variante `dark:` de Tailwind, donc sans clignotement
  au chargement) : noir sur fond clair, blanc sur fond sombre.
*/
const LOGO_LIGHT = "/logos_historiques/logo_noir_transparent.png";
const LOGO_DARK = "/logos_historiques/logo_blanc_transparent.png";

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      to="/"
      className="group inline-flex shrink-0 items-center gap-2.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label="Le Cercle"
    >
      <span className="relative block size-9 shrink-0">
        <img src={LOGO_LIGHT} alt="" className="size-full object-contain dark:hidden" />
        <img src={LOGO_DARK} alt="" className="hidden size-full object-contain dark:block" />
      </span>
      {!compact && (
        <span className="font-display text-[18px] leading-none tracking-[0.08em] text-foreground">LE CERCLE</span>
      )}
    </Link>
  );
}
