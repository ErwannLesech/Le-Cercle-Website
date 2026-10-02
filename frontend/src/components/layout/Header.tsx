import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { Logo } from "@/components/brand/Logo";
import { AuthControl, LanguageToggle, ThemeToggle } from "./Controls";
import { useI18n } from "@/contexts/AppProviders";
import { onScrollY } from "@/lib/motion";
import { visibleNavItems } from "@/nav/navItems";

/** La page courante, ou une de ses sous-pages (/equipes/omega est « Équipes »). */
const isActive = (href: string, pathname: string) => pathname === href || pathname.startsWith(`${href}/`);

/*
  En-tête fixe de la DA : marque, navigation, FR/EN, thème, compte (le lien Discord est dans le menu du compte et sur l'accueil). Il devient opaque après 60 px de
  défilement et se masque quand on descend (au-delà de 500 px), pas de menu latéral : sous 1060 px la navigation
  passe sur une seconde ligne qui défile. Les classes `solid` et `hide` sont posées directement sur l'élément
  (kit : headerOnScroll) — un rendu React par pixel de scroll serait du gaspillage.
*/
export function Header() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const header = useRef<HTMLElement>(null);
  const lastY = useRef(0);

  useEffect(
    () =>
      onScrollY((y) => {
        const element = header.current;
        if (!element) return;
        element.classList.toggle("solid", y > 60);
        const delta = y - lastY.current;
        if (Math.abs(delta) > 6) {
          element.classList.toggle("hide", delta > 0 && y > 500);
          lastY.current = y;
        }
      }),
    [],
  );
  // Nouvelle page : l'en-tête redevient visible.
  useEffect(() => {
    header.current?.classList.remove("hide");
    lastY.current = 0;
  }, [pathname]);

  return (
    <header ref={header} className="hdr">
      <div className="wrap hdr-in">
        <Logo />
        <nav className="nav" aria-label={t.navLabel}>
          {visibleNavItems
            .filter((item) => item.key !== "home")
            .map((item) =>
              item.disabled || !item.href ? (
                <span key={item.key} aria-disabled="true" className="nav-soon">
                  {t.nav[item.key]}
                </span>
              ) : (
                <Link key={item.key} to={item.href} aria-current={isActive(item.href, pathname) ? "page" : undefined}>
                  {t.nav[item.key]}
                </Link>
              ),
            )}
        </nav>
        <div className="hdr-act">
          <LanguageToggle />
          <ThemeToggle />
          <AuthControl />
        </div>
      </div>
    </header>
  );
}
