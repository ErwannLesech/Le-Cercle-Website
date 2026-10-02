import Lenis from "lenis";

/*
  Mouvement du site (DA « Saison 1 », kit d'intégration d'Aton : js/motion.js).

  Ce module est l'UNIQUE porte d'entrée des animations : les pages et les composants n'importent jamais
  GSAP ni Lenis directement. L'API (initMotion, animateHero, animatePage, pageTransition, onScrollY,
  lockScroll…) est celle du kit.

  État actuel : la couche GSAP du kit (ScrollTrigger, chorégraphie du hero, tache d'encre entre deux
  pages, carpe → dragon) n'est PAS encore branchée — elle demande d'ajouter la dépendance `gsap`, soumise à
  confirmation (CLAUDE.md). En attendant, le site est entièrement utilisable en version « statique » :
  défilement lissé par Lenis (déjà une dépendance), en-tête qui se masque, modales qui verrouillent le
  scroll ; les fonctions d'animation sont des no-op. Brancher GSAP ne touchera que ce fichier.

  Règle d'or du kit : on n'anime que `transform` et `opacity`.
  Garde-fous (identiques au kit) :
    - prefers-reduced-motion : aucune animation, pas de lissage ;
    - petite machine (≤ 4 cœurs, ≤ 4 Go) ou écran tactile (« LOW ») : scroll natif, pas de parallaxe souris,
      classe `.low` sur <html>.
*/

type NavigatorWithMemory = Navigator & { deviceMemory?: number };

const inBrowser = typeof window !== "undefined";

const isLowEnd = () => {
  const cores = navigator.hardwareConcurrency;
  const memory = (navigator as NavigatorWithMemory).deviceMemory;
  return (cores > 0 && cores <= 4) || (memory !== undefined && memory <= 4) || matchMedia("(pointer:coarse)").matches;
};

export const RM = inBrowser && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const LOW = inBrowser && isLowEnd();

/** Ce que renvoient les animations : de quoi tout remettre à zéro au démontage de la page. */
export type MotionHandle = { revert: () => void };
const NOOP_HANDLE: MotionHandle = { revert: () => {} };

/** Vrai quand la couche d'animation (GSAP) est branchée : pilote la classe `has-motion` sur <html>. */
const ANIMATIONS_READY = false;

let lenis: Lenis | null = null;
const scrollListeners = new Set<(y: number) => void>();
const emit = (y: number) => scrollListeners.forEach((listener) => listener(y));
const currentY = () => (lenis ? lenis.scroll : inBrowser ? window.scrollY : 0);

/** Appelle `listener` avec la position de défilement (et tout de suite, une fois). Renvoie le désabonnement. */
export function onScrollY(listener: (y: number) => void): () => void {
  scrollListeners.add(listener);
  listener(currentY());
  return () => {
    scrollListeners.delete(listener);
  };
}

/** À appeler une seule fois, au montage de l'application. */
export function initMotion(): { destroy: () => void } {
  const root = document.documentElement;
  if (LOW) root.classList.add("low");
  if (ANIMATIONS_READY && !RM) root.classList.add("has-motion");

  let frame = 0;
  let nativeHandler: (() => void) | null = null;
  if (!RM && !LOW) {
    lenis = new Lenis({
      duration: 1.15,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      touchMultiplier: 1.4,
    });
    lenis.on("scroll", ({ scroll }: { scroll: number }) => emit(scroll));
    const raf = (time: number) => {
      lenis?.raf(time);
      frame = requestAnimationFrame(raf);
    };
    frame = requestAnimationFrame(raf);
  } else {
    nativeHandler = () => emit(window.scrollY);
    window.addEventListener("scroll", nativeHandler, { passive: true });
  }

  return {
    destroy() {
      cancelAnimationFrame(frame);
      if (lenis) {
        lenis.destroy();
        lenis = null;
      }
      if (nativeHandler) window.removeEventListener("scroll", nativeHandler);
      root.classList.remove("has-motion", "low");
    },
  };
}

/** Remonte en haut de page (sans animation quand `immediate`). */
export function scrollToTop(immediate = true) {
  if (lenis) lenis.scrollTo(0, { immediate, force: true });
  else window.scrollTo({ top: 0, behavior: immediate || RM ? "auto" : "smooth" });
}

/** Modales (fiche joueur, menus plein écran) : bloque le défilement de la page derrière. */
let locks = 0;
export function lockScroll() {
  locks += 1;
  if (locks === 1) {
    lenis?.stop();
    document.documentElement.classList.add("modal-open");
  }
}
export function unlockScroll() {
  locks = Math.max(0, locks - 1);
  if (locks === 0) {
    lenis?.start();
    document.documentElement.classList.remove("modal-open");
  }
}

/* ---------- animations ---------- */

/** Accueil : chorégraphie du hero (couches, logo tracé au pinceau, titre, parallaxe). No-op tant que GSAP n'est pas branché. */
export function animateHero(root: HTMLElement | null, options?: { logo?: LogoHandle | null }): MotionHandle {
  // Sans animation, le logo s'affiche directement, net.
  const logo = options?.logo;
  if (logo) {
    logo.state.p = 1;
    logo.state.f = 1;
    logo.draw();
  }
  void root;
  return NOOP_HANDLE;
}

/** Pages intérieures : entrée du hero de page. No-op tant que GSAP n'est pas branché. */
export function animatePage(root: HTMLElement | null): MotionHandle {
  void root;
  return NOOP_HANDLE;
}

/** Contenu qui apparaît au scroll (grilles, compteurs, podiums, barres). No-op tant que GSAP n'est pas branché. */
export function animateContent(root: HTMLElement | null): MotionHandle {
  void root;
  return NOOP_HANDLE;
}

/**
 * Enveloppe `navigate` de React Router : la tache d'encre plein écran entre deux pages (kit :
 * pageTransition). Tant que GSAP n'est pas branché, la navigation est immédiate.
 */
export function pageTransition(navigate: (to: string) => void): (to: string) => void {
  return (to) => {
    navigate(to);
    scrollToTop(true);
  };
}

/** Le logo tracé au pinceau (cf. lib/logoPainter.ts) : l'état p (tracé) et f (fondu) sont animés de l'extérieur. */
export type LogoHandle = {
  state: { p: number; f: number };
  draw: () => void;
  destroy: () => void;
};
