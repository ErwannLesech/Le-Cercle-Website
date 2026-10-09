/*
  Espace d'administration (CMS minimal, DAT §4.1.3 option A).
  Interface en français uniquement : outil interne de l'équipe, hors du
  périmètre du sélecteur FR/EN du site public.
  L'accès est vérifié ICI pour l'affichage, et surtout côté API : chaque route
  /api/admin exige la permission de sa rubrique (401 / 403 sinon) - administrateur,
  rédacteur, manager…, cf. nav/adminSections.ts.
*/
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AppProviders";
import { usePageMeta } from "@/hooks/usePageMeta";
import { ADMIN_SECTIONS, allowedSections } from "@/nav/adminSections";
import { cn } from "@/lib/utils";

export function AdminLayout() {
  const { user, authReady } = useAuth();
  const location = useLocation();
  usePageMeta("Administration - Le Cercle", undefined, { noindex: true });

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
  if (!user.hasAdminAccess)
    return (
      <main id="main-content" className="site-container grid min-h-[50svh] place-items-center py-24 text-center">
        <div>
          <h1 className="font-display text-4xl">Accès réservé</h1>
          <p className="mt-4 text-muted-foreground">Cet espace est réservé à l’équipe du Cercle.</p>
          <Button asChild variant="outline" className="mt-6">
            <Link to="/">Retour à l’accueil</Link>
          </Button>
        </div>
      </main>
    );

  const sections = allowedSections(user);
  // Rubrique connue mais non autorisée (adresse saisie à la main) : on l'explique plutôt
  // que d'afficher une page qui échouerait sur des 403.
  const current = ADMIN_SECTIONS.find((section) => location.pathname.startsWith(section.to));
  const forbidden = current !== undefined && !sections.includes(current);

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
        {forbidden ? (
          <div role="alert" className="border border-border p-8 text-center">
            <h1 className="font-display text-3xl">Rubrique non autorisée</h1>
            <p className="mt-3 text-sm text-muted-foreground">
              Ton rôle ne donne pas accès à « {current.label} ». Demande à un administrateur si besoin.
            </p>
          </div>
        ) : (
          <Outlet />
        )}
      </div>
    </main>
  );
}
