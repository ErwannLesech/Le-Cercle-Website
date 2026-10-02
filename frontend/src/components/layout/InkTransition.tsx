import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { LOGO_WHITE } from "@/components/brand/Logo";
import { pageTransition, scrollToTop } from "@/lib/motion";

/*
  La tache d'encre entre deux pages (kit : « Seule la transition d'encre (pageTransition) est à reprendre autour de ton
  routeur »). Le voile est posé une fois ici ; un écouteur de clic, en phase de capture, prend les liens internes
  (<Link>, <a>) et passe par pageTransition(navigate) au lieu de la navigation immédiate : aucun lien du site n'a
  à être modifié.

  Laissés tels quels (navigation immédiate) : liens externes ou qui s'ouvrent ailleurs, ancres de la page, changements
  de paramètres sur la même page (?joueur=), administration, liens d'un menu déroulant (Radix doit les voir pour se fermer),
  clics avec une touche modificatrice. Un clic sur le lien de la page courante remonte en douceur en haut.
*/

export function InkTransition() {
  const navigate = useNavigate();

  useEffect(() => {
    const go = pageTransition(navigate);
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;
      if (anchor.closest('[role="menu"],[data-no-transition]')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/media/")) return;
      const here = window.location;
      if (url.pathname === here.pathname) {
        if (url.search === here.search && !url.hash) {
          // Le lien de la page où l'on est : on remonte en douceur.
          event.preventDefault();
          event.stopPropagation();
          scrollToTop(false);
        }
        return;
      }
      if (url.pathname.startsWith("/admin") || here.pathname.startsWith("/admin")) return;
      event.preventDefault();
      event.stopPropagation();
      go(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [navigate]);

  return (
    <div className="veil" aria-hidden="true">
      <img id="veilBlot" src="/img/blot.webp" alt="" />
      <img className="vl" id="veilLogo" src={LOGO_WHITE} alt="" />
    </div>
  );
}
