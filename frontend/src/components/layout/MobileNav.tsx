import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useFeatures, useI18n } from "@/contexts/AppProviders";
import { navItemsFor } from "@/nav/navItems";

/** La page courante, ou une de ses sous-pages (/equipes/omega est « Équipes »). */
const isActive = (href: string, pathname: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

/*
  Navigation des petits écrans (jusqu'à 1280 px, cf. `.nav-burger` dans da.css) : trois traits dans l'en-tête, un menu
  déroulant qui liste les rubriques. `modal={false}` : pas de verrou de défilement ni de masquage du reste de la page
  (ce verrou décalait toute la page à l'ouverture du menu sur mobile) ; un tap en dehors ou le choix d'une rubrique le ferme.
*/
export function MobileNav() {
  const { t } = useI18n();
  const visibleNavItems = navItemsFor(useFeatures());
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const Icon = open ? X : Menu;
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="ico nav-burger" aria-label={open ? t.closeMenu : t.openMenu}>
          <Icon className="size-6" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} collisionPadding={12} className="mnav-pop" aria-label={t.navLabel}>
        {visibleNavItems
          .filter((item) => item.href && !item.disabled)
          .map((item) => (
            <DropdownMenuItem key={item.key} asChild className="mnav-item">
              <Link to={item.href!} aria-current={isActive(item.href!, pathname) ? "page" : undefined}>
                {t.nav[item.key]}
              </Link>
            </DropdownMenuItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
