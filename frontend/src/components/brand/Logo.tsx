import { Link } from "react-router-dom";

/*
  Logo du Cercle (le « C » en serpent), version encre du kit de la DA (`/img/logo.webp`, transparent). La classe
  `.ink` l'inverse en thème sombre (le noir devient blanc). `LOGO_WHITE` est la version blanche, pour les fonds
  d'encre (pied de page, tache de transition).
*/
export const LOGO_INK = "/img/logo.webp";
export const LOGO_WHITE = "/img/logo_white.webp";

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="brand" aria-label="Le Cercle">
      <img className="ink" src={LOGO_INK} alt="" width={46} height={44} />
      {!compact && (
        <span>
          <b>LE CERCLE</b>
        </span>
      )}
    </Link>
  );
}
