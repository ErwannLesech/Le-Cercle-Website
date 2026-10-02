import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { DISCORD_URL } from "@/components/layout/Controls";
import { useI18n } from "@/contexts/AppProviders";
import { HOME_COPY, VALUES, pick } from "@/data/about";
import { logoPainter, type LogoLines } from "@/lib/logoPainter";
import { animateHero, scrollToElement, type MotionHandle } from "@/lib/motion";

/*
  Hero de l'accueil (kit : « Hero de l'accueil, de l'arrière vers l'avant »). Chaque couche porte sa profondeur
  (`data-depth`, en pixels d'amplitude du parallaxe souris/scroll) ; le logo est tracé au pinceau sur un canvas
  (lib/logoPainter.ts) puis fondu vers l'image nette. Entre les couches, des brumes en CSS (`.mist`) assurent le
  fondu clair/sombre. Tous les décors sont décoratifs (alt vide) et s'inversent en sombre (classe `.ink`).
*/

export function Hero() {
  const { t, locale } = useI18n();
  const hero = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [staticLogo, setStaticLogo] = useState(false);

  useEffect(() => {
    const element = hero.current;
    const target = canvas.current;
    if (!element || !target) return;
    // La chorégraphie vise toute la page d'accueil (hero + carrousel « À la une ») : on lui donne le <main>.
    const page = element.closest("main") ?? element;
    let active = true;
    let motion: MotionHandle | null = null;
    let painter: ReturnType<typeof logoPainter> | null = null;
    fetch("/img/logo_lines.json")
      .then((response) => (response.ok ? (response.json() as Promise<LogoLines>) : Promise.reject(new Error("logo lines"))))
      .then((lines) => {
        if (!active) return;
        painter = logoPainter(target, lines);
        motion = animateHero(page, { logo: painter });
      })
      .catch(() => {
        // Tracés indisponibles : le logo s'affiche directement, net, sans le tracé au pinceau.
        if (!active) return;
        setStaticLogo(true);
        motion = animateHero(page, {});
      });
    return () => {
      active = false;
      motion?.revert();
      painter?.destroy();
    };
  }, []);

  return (
    <div className="hero" id="hero" ref={hero}>
      <div className="hero-stage">
        <img className="sun ink" src="/img/sun.webp" alt="" data-depth="3" />
        <img className="hl ink cloud" src="/img/h_cloud.webp" alt="" data-depth="5" style={{ height: "auto", bottom: "34%" }} />
        <img className="hl ink" src="/img/h_far.webp" alt="" data-depth="6" />
        <div className="serpwrap">
          <img className="hl ink" src="/img/h_serpfar.webp" alt="" data-depth="8" />
        </div>
        <img className="hl ink" src="/img/h_forest.webp" alt="" data-depth="9" />
        <div className="mist" style={{ bottom: "30vh" }} />
        <img className="hl ink" src="/img/h_mid.webp" alt="" data-depth="12" />
        <div className="mist b" style={{ bottom: "14vh" }} />
        <img className="hl ink" src="/img/h_low.webp" alt="" data-depth="20" />
        <div className="cranes">
          {/* Quatre grues, une image chacune (détourées de h_cranes.webp) : chacune bat des ailes à son rythme (cf. .crane dans da.css). */}
          <div className="flock">
            {(["a", "b", "c", "d"] as const).map((bird) => (
              <span key={bird} className={`crane c${bird}`}>
                <img className="ink" src={`/img/h_crane_${bird}.webp`} alt="" />
              </span>
            ))}
          </div>
        </div>
        <img className="hl ink" src="/img/h_ledge.webp" alt="" data-depth="24" />
        <img className="hl ink" src="/img/h_nr.webp" alt="" data-depth="28" />
        <img className="hl ink" src="/img/h_nl.webp" alt="" data-depth="36" />
        <div className="mist" style={{ bottom: "-2vh", height: "12vh" }} />

        <div className="hero-center" id="heroCenter">
          <div className="hero-logo">
            {staticLogo ? (
              <img className="ink" src="/img/logo_full.webp" alt="Logo Le Cercle" />
            ) : (
              <canvas ref={canvas} id="logoCanvas" className="ink" role="img" aria-label="Logo Le Cercle" />
            )}
          </div>
          <h1 aria-label={t.heroTitle}>
            {t.heroTitle.split(" ").map((word) => (
              <span key={word} className="w" aria-hidden="true">
                {word}
              </span>
            ))}
          </h1>
          <p className="tagline">{t.heroTagline}</p>
          <ul className="values" aria-label={pick(HOME_COPY.values.label, locale)}>
            {VALUES.map((value, index) => (
              <li key={index}>
                {index > 0 && <i aria-hidden="true" />}
                <span>{pick(value, locale)}</span>
              </li>
            ))}
          </ul>
          <div className="hero-cta">
            <a className="btn btn-ink" href={DISCORD_URL} target="_blank" rel="noreferrer">
              {t.joinDiscord}
            </a>
            <Link className="btn btn-ghost" to="/classement">
              {t.seeLadder}
            </Link>
          </div>
        </div>
        <button
          type="button"
          className="scroll-hint"
          aria-label={t.da.scrollHint}
          onClick={() => scrollToElement(document.getElementById("alaune"))}
        >
          {t.da.scrollHint}
          <span aria-hidden="true" />
          <ChevronDown className="size-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
