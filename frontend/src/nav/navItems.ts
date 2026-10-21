import { COACHING_ENABLED } from "@/lib/features";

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
  | "/coaching"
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
  visibles-désactivées (cf. CLAUDE.md "Périmètre actuel") - `hidden: true`
  isole ce choix, facilement réversible en repassant à `false`.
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
  // Coaching (Lot 2, docs/coaching.md) : fermé tant que VITE_COACHING_ENABLED n'est pas « true ».
  { key: "coaching", href: "/coaching", hidden: !COACHING_ENABLED },
];

export const visibleNavItems = navItems.filter((item) => !item.hidden);
