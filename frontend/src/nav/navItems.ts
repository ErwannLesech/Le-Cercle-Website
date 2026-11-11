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
};

/*
  Entrées de menu. La Boutique (Lot 3) reste masquée (`hidden: true`).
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
  { key: "coaching", href: "/coaching" },
];

export const visibleNavItems = navItems.filter((item) => !item.hidden);
