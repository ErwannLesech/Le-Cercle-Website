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
  | "/recrutement";

export type NavItem = { key: NavKey; href?: EnabledPath; disabled?: boolean; hidden?: boolean };

/*
  Entrées de menu du Lot 1, + Coaching/Boutique (Lot 2 / Lot 3, hors périmètre
  actuel). Décision du 2026-09-19 : masquées entièrement plutôt que
  visibles-désactivées (cf. CLAUDE.md "Périmètre actuel") — `hidden: true`
  isole ce choix, facilement réversible en repassant à `false`.
*/
export const navItems: NavItem[] = [
  { key: "home", href: "/" },
  { key: "news", href: "/actualites" },
  { key: "teams", href: "/equipes" },
  { key: "events", href: "/events" },
  { key: "ladder", href: "/classement" },
  { key: "creators", href: "/createurs" },
  { key: "partners", href: "/partenaires" },
  { key: "recruitment", href: "/recrutement" },
  { key: "merch", disabled: true, hidden: true },
  { key: "coaching", disabled: true, hidden: true },
];

export const visibleNavItems = navItems.filter((item) => !item.hidden);
