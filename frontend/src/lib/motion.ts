import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

/*
  Mouvement du site (DA « Saison 1 », kit d'intégration d'Aton : js/motion.js - GSAP 3.12 + ScrollTrigger + Lenis).

  Ce module est l'UNIQUE porte d'entrée des animations : les pages et les composants n'importent jamais GSAP ni
  Lenis directement. API du kit : initMotion, animateHero, animatePage, pageTransition ; en plus, pour un site dont
  le contenu arrive de l'API après le premier rendu, animateContent (les apparitions au scroll, relancées quand les
  données sont là) et onScrollY / lockScroll / scrollToTop.

  Règle d'or du kit : on n'anime que `transform` et `opacity` (et un clip-path sur le soulignement). Jamais top/left/width.
  Garde-fous (identiques au kit) :
    - prefers-reduced-motion : aucune animation GSAP, logo affiché directement, navigation instantanée, scroll natif ;
    - petite machine (≤ 4 cœurs, ≤ 4 Go) ou écran tactile (« LOW ») : pas de Lenis (scroll natif), pas de parallaxe
      souris, classe `.low` sur <html> ;
    - la classe `.has-motion` sur <html> n'existe que si les animations tournent : le CSS (soulignement
      masqué avant d'être tracé) en dépend, le site reste entièrement lisible sans elle.
*/

gsap.registerPlugin(ScrollTrigger);

type NavigatorWithMemory = Navigator & { deviceMemory?: number };

const inBrowser = typeof window !== "undefined";

const isLowEnd = () => {
  const cores = navigator.hardwareConcurrency;
  const memory = (navigator as NavigatorWithMemory).deviceMemory;
  return (cores > 0 && cores <= 4) || (memory !== undefined && memory <= 4) || matchMedia("(pointer:coarse)").matches;
};

/*
  Forcer les animations pour une démo ou un test : `?motion=on` dans l'adresse (retenu pour la session de l'onglet),
  `?motion=auto` pour revenir au comportement normal. Ignore « mouvement réduit » et « petite machine » : à ne
  proposer qu'en connaissance de cause, jamais comme réglage par défaut.
*/
const MOTION_KEY = "lc-motion";
function forcedMotion(): boolean {
  try {
    const wanted = new URLSearchParams(location.search).get("motion");
    if (wanted === "on") sessionStorage.setItem(MOTION_KEY, "on");
    if (wanted === "auto") sessionStorage.removeItem(MOTION_KEY);
    return sessionStorage.getItem(MOTION_KEY) === "on";
  } catch {
    return false;
  }
}
const FORCED = inBrowser && forcedMotion();

export const RM = inBrowser && !FORCED && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const LOW = inBrowser && !FORCED && isLowEnd();

if (inBrowser) {
  // Aide au diagnostic : pourquoi les animations ne tournent pas (ou en partie).
  if (RM) console.info("[motion] animations coupées : le système demande « moins d'animations » (prefers-reduced-motion). Forcer : ?motion=on");
  else if (LOW) console.info("[motion] mode économe : pas de défilement lissé ni de parallaxe souris (≤ 4 cœurs, ≤ 4 Go ou écran tactile). Forcer : ?motion=on");
  else if (FORCED) console.info("[motion] animations forcées pour cet onglet (?motion=on). Retour au normal : ?motion=auto");
}

/** Ce que renvoient les animations : de quoi tout remettre à zéro au démontage de la page. */
export type MotionHandle = { revert: () => void };
const NOOP_HANDLE: MotionHandle = { revert: () => {} };

/** Le logo tracé au pinceau (cf. lib/logoPainter.ts) : l'état p (tracé) et f (fondu) sont animés de l'extérieur. */
export type LogoHandle = {
  state: { p: number; f: number };
  draw: () => void;
  destroy: () => void;
};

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

/* ---------- init globale ---------- */

/** À appeler une seule fois, au montage de l'application. */
export function initMotion(): { destroy: () => void } {
  const root = document.documentElement;
  if (LOW) root.classList.add("low");
  if (!RM) root.classList.add("has-motion");
  ScrollTrigger.config({ ignoreMobileResize: true });
  gsap.defaults({ overwrite: "auto" });

  const tick = (time: number) => lenis?.raf(time * 1000);
  let nativeHandler: (() => void) | null = null;
  if (!RM && !LOW) {
    lenis = new Lenis({
      duration: 0.95,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      touchMultiplier: 1.4,
    });
    lenis.on("scroll", () => ScrollTrigger.update());
    lenis.on("scroll", ({ scroll }: { scroll: number }) => emit(scroll));
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
  } else {
    nativeHandler = () => emit(window.scrollY);
    window.addEventListener("scroll", nativeHandler, { passive: true });
  }

  // Polices et images changent la hauteur de la page : les positions de déclenchement sont recalculées.
  const refresh = () => ScrollTrigger.refresh();
  window.addEventListener("load", refresh);
  void document.fonts?.ready.then(refresh);

  return {
    destroy() {
      gsap.ticker.remove(tick);
      window.removeEventListener("load", refresh);
      if (lenis) {
        lenis.destroy();
        lenis = null;
      }
      if (nativeHandler) window.removeEventListener("scroll", nativeHandler);
      root.classList.remove("has-motion", "low");
    },
  };
}

/** À appeler quand la hauteur de la page change sans changement de route (panneau déplié, etc.). */
export function refreshMotion() {
  ScrollTrigger.refresh();
}

/** Remonte en haut de page (sans animation quand `immediate`). */
export function scrollToTop(immediate = true) {
  if (lenis) lenis.scrollTo(0, { immediate, force: true });
  else window.scrollTo({ top: 0, behavior: immediate || RM ? "auto" : "smooth" });
}

/** Descend jusqu'à un élément de la page (bouton « Défiler » du hero) ; sans animation si l'utilisateur en a demandé moins. */
export function scrollToElement(target: HTMLElement | null) {
  if (!target) return;
  if (lenis) lenis.scrollTo(target, { duration: RM ? 0 : 1.4, force: true });
  else target.scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "start" });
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

const all = <T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string) =>
  Array.from(root.querySelectorAll<T>(selector));

/** Après avoir créé des déclencheurs, une frame plus tard : les mesures sont à jour. */
const refreshSoon = () => requestAnimationFrame(() => ScrollTrigger.refresh());

/** Retire les styles posés par GSAP sur des éléments révélés : le survol CSS (translateY, etc.) reprend la main. */
const CLEAR = "transform,opacity,visibility";

/**
 * Accueil : chorégraphie du hero (couches qui arrivent, logo tracé au pinceau, titre, profondeur au scroll et sous la
 * souris). `root` = la page d'accueil (hero + carrousel « À la une »). Les apparitions du reste de la page sont à part
 * (animateContent) : elles dépendent de données qui arrivent plus tard.
 */
export function animateHero(root: HTMLElement | null, options?: { logo?: LogoHandle | null }): MotionHandle {
  const logo = options?.logo ?? null;
  if (!root) return NOOP_HANDLE;
  if (RM) {
    if (logo) {
      logo.state.p = 1;
      logo.state.f = 1;
      logo.draw();
    }
    return NOOP_HANDLE;
  }

  let onMove: ((event: PointerEvent) => void) | null = null;
  let offscreen = false;
  const context = gsap.context(() => {
    const layers = all(root, ".hero [data-depth]");
    if (logo) {
      logo.state.p = 0;
      logo.state.f = 0;
      logo.draw();
    }
    const tl = gsap.timeline({ delay: 0.1 });
    tl.from(layers, { yPercent: 10, autoAlpha: 0, duration: 2.4, stagger: 0.1, ease: "expo.out" }, 0)
      .from(".cranes", { autoAlpha: 0, duration: 2 }, 0.8)
      .fromTo(".serpwrap", { autoAlpha: 0 }, { autoAlpha: 1, duration: 4, ease: "power1.inOut" }, 2.6)
      .from(".hero h1 .w", { yPercent: 110, duration: 1.1, stagger: 0.1, ease: "expo.out" }, 1.2)
      .from(".tagline,.values,.hero-cta,.scroll-hint", { autoAlpha: 0, y: 24, duration: 0.9, stagger: 0.08, ease: "power3.out" }, 1.5);
    if (logo)
      // Un seul geste continu (queue → arc → cou → tête) : pas de temps d'arrêt entre le corps et la tête.
      tl.to(logo.state, { p: 1, duration: 2.8, ease: "power1.inOut", onUpdate: logo.draw }, 0.35).to(
        logo.state,
        { f: 1, duration: 0.7, ease: "power1.out", onUpdate: logo.draw },
        "-=.15",
      );

    // Le serpent ondule lentement entre les sommets.
    const serpent = [
      gsap.fromTo(".serpwrap", { xPercent: -1.2 }, { xPercent: 1.6, duration: 18, yoyo: true, repeat: -1, ease: "sine.inOut" }),
      gsap.to(".serpwrap", { yPercent: -1.4, duration: 6.5, yoyo: true, repeat: -1, ease: "sine.inOut", delay: 3 }),
    ];

    // Une fois le hero hors de l'écran, plus rien n'y tourne : le serpent, la parallaxe souris et les animations CSS
    // (brumes, grues, flèche) sont suspendus (classe `.is-off`, cf. da.css), et reprennent quand on remonte.
    const heroElement = root.querySelector<HTMLElement>("#hero");
    if (heroElement) {
      ScrollTrigger.create({
        trigger: heroElement,
        start: "top bottom",
        end: "bottom top",
        onToggle: (self) => {
          offscreen = !self.isActive;
          heroElement.classList.toggle("is-off", offscreen);
          serpent.forEach((tween) => (offscreen ? tween.pause() : tween.resume()));
        },
      });
    }

    // Le défilement du hero n'est branché qu'une fois l'entrée terminée. Un tween GSAP relève sa valeur de départ à sa
    // première image : créé pendant l'entrée, celui du parallaxe aurait pris `yPercent: 10` (la position de départ de
    // l'arrivée des couches) et, au premier coup de molette, le paysage aurait sauté de 0 à 10 % d'un coup. `context.add`
    // garde ces tweens rattachés au contexte : `revert()` les nettoie comme les autres.
    tl.eventCallback("onComplete", () =>
      context.add(() => {
        // Profondeur au scroll : chaque couche monte d'autant plus qu'elle est proche.
        const scrub = { trigger: "#hero", start: "top top", end: "bottom top", scrub: true };
        layers.forEach((layer) => gsap.to(layer, { yPercent: -Number(layer.dataset.depth) * 0.35, ease: "none", scrollTrigger: scrub }));
        gsap.to("#heroCenter", {
          y: -120,
          autoAlpha: 0,
          ease: "none",
          scrollTrigger: { trigger: "#hero", start: "top top", end: "45% top", scrub: true },
        });
        gsap.to(".scroll-hint", {
          autoAlpha: 0,
          ease: "none",
          scrollTrigger: { trigger: "#hero", start: "top top", end: "12% top", scrub: true },
        });
      }),
    );
    // Les bandes de brume s'effacent dès qu'on commence à descendre (autoAlpha : masquées, donc plus peintes).
    gsap.to(all(root, ".hero .mist"), {
      autoAlpha: 0,
      ease: "none",
      scrollTrigger: { trigger: "#hero", start: "top top", end: "12% top", scrub: true },
    });

    // Profondeur sous la souris (désactivée en LOW / tactile) : un seul tween réutilisé par couche (quickTo).
    if (!LOW && matchMedia("(pointer:fine)").matches) {
      const movers = layers.map((layer) => ({
        depth: Number(layer.dataset.depth),
        x: gsap.quickTo(layer, "x", { duration: 1.2, ease: "power3" }),
        y: gsap.quickTo(layer, "y", { duration: 1.2, ease: "power3" }),
      }));
      const logoX = gsap.quickTo(".hero-logo", "x", { duration: 1.4, ease: "power3" });
      const logoY = gsap.quickTo(".hero-logo", "y", { duration: 1.4, ease: "power3" });
      onMove = (event) => {
        if (offscreen) return;
        const nx = event.clientX / innerWidth - 0.5;
        const ny = event.clientY / innerHeight - 0.5;
        movers.forEach((mover) => {
          mover.x(-nx * mover.depth * 1.4);
          mover.y(-ny * mover.depth * 0.6);
        });
        logoX(nx * 10);
        logoY(ny * 6);
      };
      window.addEventListener("pointermove", onMove, { passive: true });
    }
    refreshSoon();
  }, root);

  return {
    revert() {
      if (onMove) window.removeEventListener("pointermove", onMove);
      context.revert();
      root.querySelector("#hero")?.classList.remove("is-off");
    },
  };
}

/**
 * Pages intérieures : entrée du hero de page (couches d'encre, titre mot à mot, sur-titre et chapô), parallaxe au scroll
 * (`data-speed` = % de la hauteur du hero) et, sur le Classement, la carpe rouge qui remonte la cascade et devient
 * dragon toutes les ~44 s.
 */
export function animatePage(root: HTMLElement | null): MotionHandle {
  if (!root || RM) return NOOP_HANDLE;
  const hero = root.querySelector<HTMLElement>(".phero");
  if (!hero) return NOOP_HANDLE;

  const context = gsap.context(() => {
    gsap
      .timeline({ delay: 0.1 })
      .from(all(hero, ".ly,.sun,.stage"), { yPercent: 18, autoAlpha: 0, duration: 1.6, stagger: 0.12, ease: "expo.out" }, 0)
      .from(all(hero, "h1 .w"), { yPercent: 110, duration: 1.1, stagger: 0.08, ease: "expo.out" }, 0.2)
      .from(all(hero, ".crumb,.eyebrow,.lede"), { autoAlpha: 0, y: 20, duration: 0.8, stagger: 0.08, ease: "power3.out" }, 0.45);

    const scrub = { trigger: hero, start: "top top", end: "bottom top", scrub: true };
    all(hero, "[data-speed]").forEach((element) =>
      gsap.to(element, { y: () => Number(element.dataset.speed) * (hero.offsetHeight / 100), ease: "none", scrollTrigger: scrub }),
    );
    const inner = hero.querySelector(".in");
    if (inner) gsap.to(inner, { y: -110, autoAlpha: 0, ease: "none", scrollTrigger: scrub });

    // Classement : une carpe rouge remonte la cascade et devient dragon (le logo).
    const koi = root.querySelector<HTMLElement>("#koiRise");
    const dragon = root.querySelector<HTMLElement>("#dragonLogo");
    const ink = root.querySelector<HTMLElement>("#dragonInk");
    const stage = koi?.parentElement;
    if (koi && dragon && ink && stage) {
      // La carpe lutte contre le courant (retour d'Erwann du 2026-10-02) : elle dérive vers la gauche, balaie jusqu'au-dessus
      // de la carpe de droite, revient au centre, s'élance, recule, stagne, puis donne un dernier coup de reins jusqu'au
      // logo, où un impact fait naître le dragon. Chaque étape : [durée en s, hauteur atteinte (part de la montée),
      // décalage horizontal (part de la largeur de la scène), courbe]. Le cycle repart du bassin dès que le dragon est apparu.
      const STEPS: [number, number, number, string][] = [
        // Toute la lutte se joue au-dessus des carpes du bassin (la plus haute est à ~0,5 de la montée) pour ne pas les
        // traverser ; les stagnations sont assez longues pour qu'on ait le temps de les regarder.
        [3.0, 0.22, -0.03, "sine.inOut"], // dérive vers la gauche
        [4.0, 0.46, 0.032, "sine.inOut"], // balayage vers la droite, au-dessus de la carpe grise
        [1.4, 0.58, 0.015, "power2.out"], // premier effort : elle accélère…
        [2.2, 0.5, 0.015, "sine.inOut"], //  …puis le courant la fait redescendre
        [4.5, 0.53, 0.015, "sine.inOut"], //  elle stagne en reprenant son souffle
        [2.2, 0.72, 0.012, "power3.out"], // deuxième élan
        [2.0, 0.63, 0.008, "sine.inOut"], //  qui retombe un peu
        [2.4, 0.65, 0, "sine.inOut"], //      elle tient bon
        [1.0, 0.61, 0, "power1.in"], //       elle recule pour prendre de l'élan
        [1.3, 1, 0, "power3.in"], //          dernière montée, de plus en plus vite jusqu'au logo
      ];
      const RISE = STEPS.reduce((total, step) => total + step[0], 0);
      const SWAY_LEGS = Math.round(RISE / 1.8); // allers du balancement de nageuse, en nombre entier sur toute la montée
      const DRIFT_LEGS = Math.round(RISE / 2.7);
      const rise = gsap.timeline();
      rise
        .to(koi, { autoAlpha: 1, duration: 1.4, ease: "sine.out" }, 0)
        .fromTo(koi, { rotation: -5 }, { rotation: 5, duration: RISE / SWAY_LEGS, yoyo: true, repeat: SWAY_LEGS - 1, ease: "sine.inOut" }, 0)
        .fromTo(koi, { xPercent: -8 }, { xPercent: 8, duration: RISE / DRIFT_LEGS, yoyo: true, repeat: DRIFT_LEGS - 1, ease: "sine.inOut" }, 0);
      let at = 0;
      for (const [duration, climb, drift, ease] of STEPS) {
        rise.to(koi, { y: () => -stage.offsetHeight * 0.64 * climb, x: () => stage.offsetWidth * drift, duration, ease }, at);
        at += duration;
      }
      gsap
        .timeline({ repeat: -1, repeatDelay: 1.5, delay: 1.5 })
        .set(koi, { autoAlpha: 0, y: 0, x: 0, xPercent: 0, rotation: 0, scale: 1 })
        .add(rise)
        // L'impact : la carpe se gonfle une fraction de seconde avant de se dissoudre, et le dragon encaisse le coup.
        .to(koi, { scale: 1.35, duration: 0.14, ease: "power2.out" })
        .to(koi, { scale: 0.35, autoAlpha: 0, rotation: 140, y: "-=14", duration: 0.8, ease: "power2.in" })
        .fromTo(ink, { scale: 0.2, autoAlpha: 0.75 }, { scale: 2.1, autoAlpha: 0, duration: 1.9, ease: "power2.out" }, "<.3")
        .fromTo(dragon, { scale: 1, rotation: 0 }, { scale: 1.45, rotation: -14, duration: 0.45, ease: "back.out(3)" }, "<")
        .to(dragon, { scale: 1, rotation: 0, duration: 1.8, ease: "elastic.out(1,.3)" });
    }
    refreshSoon();
  }, root);

  return { revert: () => context.revert() };
}

/**
 * Tout ce qui apparaît au scroll (kit : `common`) : soulignements tracés, titres de section, blocs `.reveal`, compteurs,
 * podiums, barres, bannières, grilles ; et, sur l'accueil, la bande de recrutement, les chiffres, la frise et
 * l'organigramme. Relancé quand les données arrivent : GSAP n'anime que ce qui est déjà dans le DOM.
 */
export function animateContent(root: HTMLElement | null): MotionHandle {
  if (!root || RM) return NOOP_HANDLE;
  /** Remet le texte des compteurs à leur valeur finale au démontage (le texte est géré par React, pas par GSAP). */
  const restore: (() => void)[] = [];

  const context = gsap.context(() => {
    const at = (trigger: Element, start: string) => ({ trigger, start });

    all(root, ".uline").forEach((element) =>
      gsap.to(element, { clipPath: "inset(0 0% 0 0)", duration: 1.1, ease: "power2.out", scrollTrigger: at(element, "top 90%") }),
    );
    all(root, ".shead h2").forEach((element) =>
      gsap.from(element, { yPercent: 35, autoAlpha: 0, duration: 1, ease: "power3.out", clearProps: CLEAR, scrollTrigger: at(element, "top 90%") }),
    );
    all(root, ".reveal").forEach((element) =>
      gsap.from(element, { y: 50, autoAlpha: 0, duration: 1, ease: "power3.out", clearProps: CLEAR, scrollTrigger: at(element, "top 88%") }),
    );
    all(root, ".reveal-stagger").forEach((element) =>
      gsap.from(element.children, { y: 40, autoAlpha: 0, duration: 0.8, stagger: 0.1, ease: "power3.out", clearProps: CLEAR, scrollTrigger: at(element, "top 88%") }),
    );
    all(root, ".count").forEach((element) => {
      const to = Number(element.dataset.to);
      if (!Number.isFinite(to)) return;
      const final = element.textContent ?? String(to);
      const counter = { v: 0 };
      restore.push(() => {
        element.textContent = final;
      });
      gsap.fromTo(
        counter,
        { v: 0 },
        {
          v: to,
          duration: 1.8,
          ease: "power2.out",
          scrollTrigger: at(element, "top 92%"),
          onUpdate: () => {
            element.textContent = String(Math.round(counter.v));
          },
        },
      );
    });
    all(root, ".podium").forEach((element) =>
      gsap.from(element.children, { yPercent: 60, autoAlpha: 0, duration: 1.1, stagger: 0.12, ease: "expo.out", clearProps: CLEAR, scrollTrigger: at(element, "top 82%") }),
    );
    all(root, ".bars .fill").forEach((element) =>
      gsap.from(element, { scaleX: 0, duration: 1.4, ease: "expo.out", clearProps: CLEAR, scrollTrigger: at(element, "top 94%") }),
    );
    all(root, ".feat-head,.feat").forEach((element) =>
      gsap.from(element, { y: 50, autoAlpha: 0, duration: 1.1, ease: "expo.out", clearProps: CLEAR, scrollTrigger: at(element, "top 90%") }),
    );
    all(root, ".bnrow,.bgrid").forEach((element) =>
      gsap.from(all(element, ".cloth"), { scaleY: 0, duration: 1.1, stagger: 0.1, ease: "expo.out", clearProps: CLEAR, scrollTrigger: at(element, "top 85%") }),
    );
    all(root, ".ngrid,.cgrid").forEach((element) =>
      gsap.from(element.children, { y: 60, autoAlpha: 0, duration: 0.9, stagger: 0.08, ease: "power3.out", clearProps: CLEAR, scrollTrigger: at(element, "top 86%") }),
    );

    // --- Accueil : bande de recrutement ---
    const recruit = root.querySelector(".recruit");
    if (recruit) {
      all(recruit, ".ly").forEach((layer, index) =>
        gsap.fromTo(
          layer,
          { yPercent: 18 + index * 10 },
          { yPercent: 0, ease: "none", scrollTrigger: { trigger: recruit, start: "top bottom", end: "bottom bottom", scrub: true } },
        ),
      );
      gsap.from(all(recruit, "h2"), { yPercent: 30, autoAlpha: 0, duration: 1.1, ease: "power3.out", scrollTrigger: at(recruit, "top 70%") });
      const chips = recruit.querySelector(".rchips");
      if (chips)
        gsap.from(all(chips, "a"), { y: 20, autoAlpha: 0, duration: 0.6, stagger: 0.05, ease: "power3.out", scrollTrigger: at(chips, "top 90%") });
    }

    // --- Accueil : la structure ---
    const structure = root.querySelector(".structure");
    if (structure) {
      const kanji = structure.querySelector(".kanji-bg");
      if (kanji)
        gsap.fromTo(kanji, { yPercent: -10 }, { yPercent: 20, ease: "none", scrollTrigger: { trigger: structure, start: "top bottom", end: "bottom top", scrub: true } });
      const stats = structure.querySelector(".stats");
      if (stats) gsap.from(all(stats, ".stat"), { y: 40, autoAlpha: 0, duration: 0.9, stagger: 0.12, ease: "power3.out", scrollTrigger: at(stats, "top 85%") });

      const timeline = structure.querySelector<HTMLElement>("#timeline");
      if (timeline) {
        // Le trait se remplit de gauche à droite pendant que la frise traverse l'écran.
        gsap.fromTo(
          all(timeline, ".tl-rail i"),
          { scaleX: 0 },
          { scaleX: 1, ease: "none", scrollTrigger: { trigger: timeline, start: "top 75%", end: "top 35%", scrub: true } },
        );
        // clearProps : rend la main au CSS (la pastille grossit au survol, ce que le transform inline de GSAP bloquerait).
        gsap.from(all(timeline, ".chap"), { y: 50, autoAlpha: 0, duration: 0.9, stagger: 0.18, ease: "power3.out", clearProps: CLEAR, scrollTrigger: at(timeline, "top 78%") });
        gsap.from(all(timeline, ".chap .dot"), { scale: 0, duration: 0.7, stagger: 0.18, ease: "back.out(2.2)", clearProps: CLEAR, scrollTrigger: at(timeline, "top 78%") });
      }

      const org = structure.querySelector<HTMLElement>("#org");
      if (org) {
        const paths = all(org, ".orb-svg .spoke");
        gsap.set(paths, { strokeDasharray: "1 1", strokeDashoffset: 1 });
        gsap
          .timeline({ scrollTrigger: at(org, "top 75%") })
          .from(all(org, ".orb-core"), { scale: 0.6, autoAlpha: 0, duration: 0.7, ease: "back.out(2)", clearProps: CLEAR })
          .to(paths, { strokeDashoffset: 0, duration: 0.8, stagger: 0.1, ease: "power2.inOut", clearProps: "strokeDasharray,strokeDashoffset" }, "-=.2")
          .from(all(org, ".orb-pole"), { scale: 0, autoAlpha: 0, duration: 0.6, stagger: 0.1, ease: "back.out(2)", clearProps: CLEAR }, "-=.7")
          .from(all(org, ".orb-detail"), { y: 24, autoAlpha: 0, duration: 0.6, ease: "power3.out", clearProps: CLEAR }, "-=.3");
      }
    }
    refreshSoon();
  }, root);

  return {
    revert() {
      context.revert();
      restore.forEach((fn) => fn());
    },
  };
}

/* ---------- transition d'encre entre pages ---------- */

/**
 * Enveloppe `navigate` de React Router : la tache d'encre plein écran entre deux pages (le markup `.veil` est posé une
 * fois dans le layout, cf. components/layout/InkTransition.tsx). Mouvement réduit : navigation instantanée.
 */
export function pageTransition(navigate: (to: string) => void): (to: string) => void {
  let busy = false;
  return (to) => {
    if (busy) return;
    if (RM) {
      navigate(to);
      scrollToTop(true);
      return;
    }
    const veil = document.querySelector<HTMLElement>(".veil");
    const blot = document.getElementById("veilBlot");
    const mark = document.getElementById("veilLogo");
    if (!veil || !blot || !mark) {
      navigate(to);
      return;
    }
    busy = true;
    lenis?.stop();
    gsap
      .timeline({
        onComplete: () => {
          busy = false;
          gsap.set(veil, { visibility: "hidden" });
          // Une modale ouverte pendant la transition garde le scroll bloqué.
          if (locks === 0) lenis?.start();
        },
      })
      .set(veil, { visibility: "visible" })
      .set(blot, { scale: 0, rotation: -20, autoAlpha: 1 })
      .set(mark, { autoAlpha: 0, scale: 0.85 })
      .to(blot, { scale: 6, rotation: 0, duration: 0.7, ease: "power3.in" })
      .to(mark, { autoAlpha: 1, scale: 1, duration: 0.35, ease: "power2.out" }, "-=.15")
      .add(() => {
        navigate(to);
        scrollToTop(true);
      })
      .to(mark, { autoAlpha: 0, duration: 0.3 }, "+=.2")
      .to(blot, { scale: 9, autoAlpha: 0, duration: 0.7, ease: "power2.out" }, "<");
  };
}
