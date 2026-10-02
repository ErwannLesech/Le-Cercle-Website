import { useEffect, type DependencyList, type RefObject } from "react";
import { animateContent, animatePage } from "@/lib/motion";

/**
 * Animations d'une page intérieure (kit : animatePage). Deux temps :
 *  - le hero de la page, une seule fois au montage ;
 *  - le contenu qui apparaît au scroll (grilles, podiums, barres, compteurs), RELANCÉ quand les données
 *    arrivent (`deps`) : les éléments n'existent pas encore au montage, GSAP ne peut animer que ce qui est dans le DOM.
 */
export function usePageMotion(root: RefObject<HTMLElement | null>, deps: DependencyList = []) {
  useEffect(() => {
    const handle = animatePage(root.current);
    return () => handle.revert();
  }, [root]);
  useContentMotion(root, deps);
}

/** Seulement le contenu (accueil : le hero a sa propre chorégraphie). */
export function useContentMotion(root: RefObject<HTMLElement | null>, deps: DependencyList = []) {
  useEffect(() => {
    const handle = animateContent(root.current);
    return () => handle.revert();
    // `deps` : les données dont dépend ce qui est à l'écran. Le reste (`root`) est stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, ...deps]);
}
