import { Link } from "react-router-dom";
import { usePageMeta } from "@/hooks/usePageMeta";

export function NotFound() {
  usePageMeta("404 - Le Cercle", undefined, { noindex: true });
  return (
    <div className="grid min-h-[65svh] place-items-center px-4 text-center">
      <div>
        <h1 className="font-display text-7xl">404</h1>
        <p className="mt-3 text-muted-foreground">Page introuvable</p>
        <Link to="/" className="mt-6 inline-block text-primary underline">
          Retour à l’accueil
        </Link>
      </div>
    </div>
  );
}
