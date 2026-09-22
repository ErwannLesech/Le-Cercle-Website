import { useCallback, useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";

/**
 * État d'un carrousel de `count` éléments. Le défilement automatique (toutes les `autoMs` ms,
 * `null` pour le couper) s'arrête tout seul dès qu'on survole ou qu'on navigue au clavier dans
 * le carrousel, sur demande (bouton pause) et si l'utilisateur a demandé moins d'animations.
 * L'index reste valide si le nombre d'éléments change (un événement qui se termine).
 */
export function useCarousel(count: number, autoMs: number | null) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [engaged, setEngaged] = useState(false); // survol ou focus dans le carrousel
  const reduceMotion = useReducedMotion();

  const go = useCallback((target: number) => setIndex(count === 0 ? 0 : ((target % count) + count) % count), [count]);
  const current = count === 0 ? 0 : Math.min(index, count - 1);
  const autoplaying = autoMs !== null && count > 1 && !paused && !engaged && !reduceMotion;

  useEffect(() => {
    if (!autoplaying || autoMs === null) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % count), autoMs);
    return () => window.clearInterval(timer);
  }, [autoplaying, autoMs, count, index]); // `index` : un changement manuel repart d'un délai complet

  return {
    index: current,
    go,
    next: () => go(current + 1),
    prev: () => go(current - 1),
    paused,
    togglePause: () => setPaused((value) => !value),
    autoplaying,
    /** À poser sur le conteneur du carrousel. */
    engagement: {
      onMouseEnter: () => setEngaged(true),
      onMouseLeave: () => setEngaged(false),
      onFocus: () => setEngaged(true),
      onBlur: () => setEngaged(false),
    },
  };
}
