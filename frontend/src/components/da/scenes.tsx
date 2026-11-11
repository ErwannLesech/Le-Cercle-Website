import type { CSSProperties } from "react";

/*
  Une scène d'encre par page (kit : « Une scène par page »). Tous les décors sont des WebP transparents déjà
  rendus (/img/…), posés en `position:absolute; bottom:0; width:100%` : rien n'est calculé dans le navigateur.
  Ils sont décoratifs (alt vide) et s'inversent en thème sombre (cf. da.css). `data-speed` = amplitude du
  parallaxe au scroll, en % de la hauteur du hero.
*/

const img = (name: string) => `/img/${name}.webp`;
const at = (style: CSSProperties) => style;

export function NewsScene() {
  return (
    <>
      {/* Décor remonté comme sur Partenaires (il était rogné de 5 et 7 vw par le bas), 2026-10-02. */}
      <img className="ly" src={img("a1")} alt="" data-speed="6" style={{ bottom: 0 }} />
      <div className="stage" data-speed="14" style={{ bottom: 0 }}>
        <img className="base swell" src={img("a2")} alt="" />
        <img className="bob" src={img("boat")} alt="" style={at({ left: "44%", top: "66%", width: "10%" })} />
      </div>
      <div className="mist" style={{ bottom: "4vh", zIndex: 1 }} />
    </>
  );
}

export function EventsScene() {
  return (
    <>
      <img className="ly" src={img("ev1")} alt="" data-speed="5" />
      <div className="stage" data-speed="-6" style={{ bottom: "auto", top: 0 }}>
        <img className="fw" src={img("fw1")} alt="" style={at({ left: "58%", top: "4%", width: "22%" })} />
        <img className="fw" src={img("fw3")} alt="" style={at({ left: "80%", top: "14%", width: "15%", animationDelay: "-1.6s" })} />
        <img className="fw" src={img("fw2")} alt="" style={at({ left: "47%", top: "26%", width: "14%", animationDelay: "-3.1s" })} />
        <img className="fw" src={img("fw4")} alt="" style={at({ left: "70%", top: "36%", width: "10%", animationDelay: "-4.2s" })} />
      </div>
      <img className="ly" src={img("ev2")} alt="" data-speed="12" />
    </>
  );
}

/** Décor remonté (le défaut de da.css est -5vw : le bas de l'image était rogné) ; décision développeur du 2026-10-02. */
const TEAMS_BOTTOM = "-2vw";

export function TeamsScene() {
  return (
    <>
      <img className="ly" src={img("q1")} alt="" data-speed="4" style={{ bottom: TEAMS_BOTTOM }} />
      <div className="mist" style={{ bottom: "22vh" }} />
      <img className="ly sway" src={img("q2")} alt="" data-speed="9" style={{ bottom: TEAMS_BOTTOM }} />
      <div className="mist b" style={{ bottom: "8vh", height: "14vh" }} />
      <img className="ly sway" src={img("q3")} alt="" data-speed="15" style={{ animationDuration: "5s", bottom: TEAMS_BOTTOM }} />
    </>
  );
}

/**
 * Cascade et bassin aux carpes. Une seule carpe rouge, celle qui remonte la cascade (lib/motion.ts) puis devient dragon
 * (le logo) ; elle repart du bassin dès que le dragon est apparu. Les autres carpes du bassin sont d'encre ou grises.
 */
export function LadderScene() {
  return (
    <>
      <div className="stage" data-speed="8">
        <img className="base" src={img("c1")} alt="" />
        <div className="fall" style={{ left: "53.2%", width: "12.4%", top: "36%", bottom: 0 }}>
          <div className="strip" />
        </div>
        <img id="dragonInk" src={img("blot_soft")} alt="" style={at({ left: "53.4%", top: 0, width: "12%", opacity: 0 })} />
        <div className="float" style={at({ left: "56.2%", top: "9%", width: "6.4%" })}>
          <img id="dragonLogo" src={img("logo")} alt="" style={{ width: "100%", display: "block" }} />
        </div>
        <img id="koiRise" src={img("koi_red")} alt="" style={at({ left: "57.3%", top: "82%", width: "4.4%", opacity: 0 })} />
        <img className="koi" src={img("koi_ink")} alt="" style={at({ left: "54.2%", top: "50%", width: "4.2%", animationDelay: "-1.2s" })} />
        <img className="koi" src={img("koi_grey")} alt="" style={at({ left: "60.6%", top: "62%", width: "4%", animationDelay: "-2.3s" })} />
        <img className="koi" src={img("koi_ink")} alt="" style={at({ left: "56.8%", top: "74%", width: "3.6%", animationDelay: "-.6s" })} />
        <img src={img("splash")} alt="" style={at({ left: "50%", top: "78%", width: "20%" })} />
        <img className="base" src={img("pool")} alt="" style={{ top: "auto", bottom: "-2%", height: "auto" }} />
      </div>
      <div className="mist" style={{ bottom: 0, height: "12vh" }} />
    </>
  );
}

/** Cerisier et pétales qui tombent. */
export function CreatorsScene() {
  return (
    <>
      <img className="ly" src={img("k1")} alt="" data-speed="6" />
      <img className="sun" src={img("moon")} alt="" data-speed="-6" style={{ right: "8%", top: "6%", width: "clamp(200px,26vw,380px)" }} />
      <img className="ly sway" src={img("k2")} alt="" data-speed="-10" style={{ bottom: "auto", top: 0, transformOrigin: "top right" }} />
      <div aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <span
            key={i}
            className="petal"
            style={{
              left: `${40 + i * 7}%`,
              animationDuration: `${9 + (i % 4) * 2.5}s`,
              animationDelay: `${-i * 1.7}s`,
              transform: `scale(${0.6 + (i % 3) * 0.25})`,
            }}
          />
        ))}
      </div>
    </>
  );
}

/** Pont et bateau à voile. */
export function PartnersScene() {
  return (
    <>
      {/* bottom: 0 plutôt que le -5vw par défaut : l'image entière est visible, plus rognée par le bas (2026-10-02). */}
      <img className="ly" src={img("p1")} alt="" data-speed="5" style={{ bottom: 0 }} />
      <div className="mist b" style={{ bottom: "12vh" }} />
      <div className="stage" data-speed="12" style={{ bottom: 0 }}>
        <div className="sail" style={at({ left: "46%", top: "72%", width: "13%" })}>
          <img className="bob" src={img("boat_big")} alt="" style={{ width: "100%", display: "block" }} />
        </div>
        <img className="base" src={img("p2")} alt="" />
      </div>
    </>
  );
}

export function RecruitScene() {
  return (
    <>
      <img className="sun" src={img("sun")} alt="" data-speed="-14" style={{ left: "62%", top: "6%" }} />
      <img className="ly" src={img("r1")} alt="" data-speed="6" />
      <div className="mist" style={{ bottom: "20vh" }} />
      <img className="ly" src={img("r2")} alt="" data-speed="14" style={{ left: "22%", width: "74%" }} />
      <div className="mist b" style={{ bottom: 0, height: "12vh" }} />
    </>
  );
}

export function AccountScene() {
  return (
    <>
      <img className="ly ink" src={img("h_far")} alt="" data-speed="5" style={{ opacity: 0.7 }} />
      <img className="sun ink" src={img("moon")} alt="" data-speed="-6" style={{ right: "10%", top: "10%", width: "clamp(180px,20vw,300px)" }} />
      <div className="mist" style={{ bottom: "8vh" }} />
      <img className="ly ink" src={img("h_nr")} alt="" data-speed="12" />
    </>
  );
}

/** Coaching : la lune au-dessus des crêtes, deux plans de montagnes et une brume (même vocabulaire que le compte). */
export function CoachingScene() {
  return (
    <>
      <img className="sun" src={img("sun")} alt="" data-speed="-10" style={{ right: "12%", top: "8%" }} />
      <img className="ly" src={img("h_mid")} alt="" data-speed="5" style={{ bottom: 0 }} />
      <div className="mist" style={{ bottom: "14vh" }} />
      <img className="ly" src={img("h_low")} alt="" data-speed="12" style={{ bottom: "-2vw" }} />
      <div className="mist b" style={{ bottom: 0, height: "12vh" }} />
    </>
  );
}
