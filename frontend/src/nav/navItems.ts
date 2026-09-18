export type NavKey =
  | "home"
  | "news"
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
  | "/events"
  | "/classement"
  | "/createurs"
  | "/partenaires"
  | "/recrutement";

export type NavItem = { key: NavKey; href?: EnabledPath; disabled?: boolean };

/*
  Entrées de menu du Lot 1, + Coaching/Boutique visibles mais désactivées
  (Lot 2 / Lot 3 hors périmètre, cf. CLAUDE.md "Périmètre actuel").
*/
export const navItems: NavItem[] = [
  { key: "home", href: "/" },
  { key: "news", href: "/actualites" },
  { key: "events", href: "/events" },
  { key: "ladder", href: "/classement" },
  { key: "creators", href: "/createurs" },
  { key: "partners", href: "/partenaires" },
  { key: "recruitment", href: "/recrutement" },
  { key: "merch", disabled: true },
  { key: "coaching", disabled: true },
];
