export type NavKey =
  | "home"
  | "news"
  | "teams"
  | "events"
  | "ladder"
  | "creators"
  | "partners"
  | "recruitment"
  | "merch"
  | "coaching";

export type EnabledPath =
  | "/"
  | "/actualites"
  | "/equipes"
  | "/events"
  | "/classement"
  | "/createurs"
  | "/partenaires"
  | "/recrutement"
  | "/coaching";

export type NavItem = {
  key: NavKey;
  href?: EnabledPath;
  disabled?: boolean;
  hidden?: boolean;
  /** Entrée affichée seulement si la fonctionnalité est ouverte à ce visiteur (cf. `Features`). */
  feature?: "coaching";
};

/*
  Entrées de menu. La Boutique (Lot 3) reste masquée (`hidden: true`). Le Coaching (Lot 2) n'apparaît
  que si le backend l'ouvre à ce visiteur : `COACHING_PUBLIC=true`, ou bêta privée (administrateur du
  coaching, bêta-testeur), cf. `/api/auth/features`.
*/
export const navItems: NavItem[] = [
  { key: "home", href: "/" },
  { key: "news", href: "/actualites" },
  { key: "events", href: "/events" },
  { key: "teams", href: "/equipes" },
  { key: "ladder", href: "/classement" },
  { key: "creators", href: "/createurs" },
  { key: "partners", href: "/partenaires" },
  { key: "recruitment", href: "/recrutement" },
  { key: "merch", disabled: true, hidden: true },
  { key: "coaching", href: "/coaching", feature: "coaching" },
];

export const visibleNavItems = navItems.filter((item) => !item.hidden && !item.feature);

/** Entrées visibles pour ce visiteur (les fonctionnalités en bêta n'apparaissent qu'à ceux qui y ont accès). */
export function navItemsFor(features: { coaching: boolean }): NavItem[] {
  return navItems.filter((item) => !item.hidden && (!item.feature || features[item.feature]));
}
