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
  En-tête fixe de la DA : marque, navigation, FR/EN, thème, compte (le lien Discord est dans le menu du compte et sur l'accueil). Il reste toujours
  visible (décision d'Erwann : il ne se masque plus quand on descend) et, après 60 px de défilement, prend un fond
  légèrement translucide avec un flou. Pas de menu latéral : sous 1060 px la navigation passe sur une seconde ligne
  qui défile. La classe `solid` est posée directement sur l'élément (kit : headerOnScroll) — un rendu React par pixel
  de scroll serait du gaspillage.
*/
export function Header() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const header = useRef<HTMLElement>(null);

  useEffect(
    () =>
      onScrollY((y) => {
        header.current?.classList.toggle("solid", y > 60);
      }),
    [],
  );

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
