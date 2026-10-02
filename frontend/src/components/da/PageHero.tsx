import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "@/contexts/AppProviders";

/*
  Hero illustré de chaque page intérieure (kit : « chaque page a son hero illustré : titre, sur-titre, chapô et
  2 à 3 couches d'encre en parallaxe (data-speed) »). La scène (couches d'encre) est propre à chaque page,
  cf. scenes.tsx ; les `data-speed` sont lus par animatePage (lib/motion.ts).
*/

export function PageHero({
  scene,
  overlay,
  breadcrumb,
  eyebrow,
  title,
  lede,
  compact,
  children,
}: {
  /** Couches d'encre, dans `.scene`. */
  scene: ReactNode;
  /** Éléments posés entre la scène et le texte (le gong du recrutement). */
  overlay?: ReactNode;
  /** Dernier maillon du fil d'Ariane (« Actualités ») ; « Accueil / » est ajouté. */
  breadcrumb: string;
  eyebrow: string;
  title: string;
  lede?: string;
  /** Hero plus bas (page Compte). */
  compact?: boolean;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const style: CSSProperties | undefined = compact ? { height: "56vh", minHeight: 420 } : undefined;
  return (
    <div className="phero" style={style}>
      <div className="scene">{scene}</div>
      <div className="glow" />
      {overlay}
      <div className="wrap in">
        <div>
          <nav className="crumb" aria-label={t.da.breadcrumb}>
            <Link to="/">{t.nav.home}</Link> / {breadcrumb}
          </nav>
          <p className="eyebrow">{eyebrow}</p>
          <h1 aria-label={title}>
            {title.split(" ").map((word, index) => (
              <Fragment key={index}>
                {index > 0 && " "}
                <span className="w" aria-hidden="true">
                  {word}
                </span>
              </Fragment>
            ))}
          </h1>
          {lede && <p className="lede">{lede}</p>}
          {children}
        </div>
      </div>
    </div>
  );
}
