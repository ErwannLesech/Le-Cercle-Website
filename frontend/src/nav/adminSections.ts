import {
  CalendarDays,
  GraduationCap,
  Handshake,
  Images,
  KeyRound,
  Newspaper,
  ScrollText,
  Shield,
  UserRound,
  Video,
  type LucideIcon,
} from "lucide-react";
import { COACHING_ENABLED } from "@/lib/features";

/*
  Rubriques de l'administration et permission qui ouvre chacune (cf. les rôles dans
  backend/app/core/permissions.py). Ici on ne fait qu'AFFICHER : l'API refuse de toute
  façon une requête sans le droit.
  `permissions` : au moins une suffit ; absent = réservé aux administrateurs.
*/
export type AdminSection = {
  to: string;
  label: string;
  icon: LucideIcon;
  permissions?: string[];
};

export const ADMIN_SECTIONS: AdminSection[] = [
  { to: "/admin/actualites", label: "Actualités", icon: Newspaper, permissions: ["posts"] },
  { to: "/admin/evenements", label: "Événements", icon: CalendarDays, permissions: ["events"] },
  { to: "/admin/equipes", label: "Équipes", icon: Shield, permissions: ["teams"] },
  { to: "/admin/joueurs", label: "Joueurs", icon: UserRound, permissions: ["players", "own_team_players"] },
  { to: "/admin/partenaires", label: "Partenaires", icon: Handshake, permissions: ["partners"] },
  { to: "/admin/createurs", label: "Créateurs", icon: Video, permissions: ["creators"] },
  ...(COACHING_ENABLED
    ? [{ to: "/admin/coaching", label: "Coaching", icon: GraduationCap, permissions: ["coaching"] }]
    : []),
  {
    to: "/admin/visuels",
    label: "Visuels",
    icon: Images,
    permissions: ["posts", "events", "teams", "players", "own_team_players", "partners", "creators"],
  },
  { to: "/admin/permissions", label: "Permissions", icon: KeyRound },
  { to: "/admin/journal", label: "Journal", icon: ScrollText },
];

/** Rubriques ouvertes à ce compte (un administrateur a toutes les permissions). */
export function allowedSections(user: { isAdmin: boolean; permissions: string[] }): AdminSection[] {
  return ADMIN_SECTIONS.filter((section) =>
    section.permissions ? section.permissions.some((key) => user.permissions.includes(key)) : user.isAdmin,
  );
}
