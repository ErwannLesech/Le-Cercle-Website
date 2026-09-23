/*
  Espace d'administration (CMS minimal, DAT §4.1.3 option A).
  Interface en français uniquement : outil interne de l'équipe, hors du
  périmètre du sélecteur FR/EN du site public.
  L'accès est vérifié ICI pour l'affichage, et surtout côté API : chaque route
  /api/admin exige une session administrateur (401 / 403 sinon).
*/
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { CalendarDays, Handshake, Newspaper, Shield, UserRound, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AppProviders";
import { usePageMeta } from "@/hooks/usePageMeta";
import { cn } from "@/lib/utils";

// Rubriques du CMS (Option A du DAT : actualités, événements, partenaires, créateurs),
// plus les équipes et les joueurs de la structure (page Équipes).
const sections = [
  { to: "/admin/actualites", label: "Actualités", icon: Newspaper },
  { to: "/admin/evenements", label: "Événements", icon: CalendarDays },
  { to: "/admin/equipes", label: "Équipes", icon: Shield },
  { to: "/admin/joueurs", label: "Joueurs", icon: UserRound },
  { to: "/admin/partenaires", label: "Partenaires", icon: Handshake },
  { to: "/admin/createurs", label: "Créateurs", icon: Video },
];

export function AdminLayout() {
  const { user, authReady } = useAuth();
  const location = useLocation();
  usePageMeta("Administration — Le Cercle");

  if (!authReady)
    return (
      <main id="main-content" className="site-container py-24 text-center text-sm text-muted-foreground" role="status">
        Chargement…
      </main>
    );
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/connexion?next=${next}`} replace />;
  }
  if (!user.isAdmin)
    return (
      <main id="main-content" className="site-container grid min-h-[50svh] place-items-center py-24 text-center">
        <div>
          <h1 className="font-display text-4xl">Accès réservé</h1>
          <p className="mt-4 text-muted-foreground">Cet espace est réservé aux administrateurs du Cercle.</p>
          <Button asChild variant="outline" className="mt-6">
            <Link to="/">Retour à l’accueil</Link>
          </Button>
        </div>
      </main>
    );

  return (
    <main id="main-content" className="site-container grid grid-cols-1 gap-8 py-10 lg:grid-cols-[210px_minmax(0,1fr)] lg:gap-12">
      <aside className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">Administration</p>
        <nav aria-label="Rubriques d’administration" className="mt-4 flex gap-1 overflow-x-auto lg:flex-col">
          {sections.map((section) => (
            <NavLink
              key={section.label}
              to={section.to}
              className={({ isActive }) =>
                cn(
                  "flex shrink-0 items-center gap-2 border-l-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )
              }
            >
              <section.icon className="size-4" />
              {section.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="min-w-0">
        <Outlet />
      </div>
    </main>
  );
}
