/*
  Icônes de rôle (Community Dragon), même CDN et mêmes noms de fichiers que le
  backend (app/services/riot_assets.py) - utile côté client quand aucun compte
  n'est encore là pour porter l'adresse déjà construite (ex. les boutons de
  filtre par rôle, affichés même sans résultat pour ce poste).
*/
const COMMUNITY_DRAGON_POSITIONS =
  "https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/svg";

const POSITION_ICON_NAMES: Record<string, string> = {
  top: "position-top",
  jungle: "position-jungle",
  mid: "position-middle",
  adc: "position-bottom",
  support: "position-utility",
};

export function positionIconUrl(position: string): string {
  const name = POSITION_ICON_NAMES[position];
  return name ? `${COMMUNITY_DRAGON_POSITIONS}/${name}.svg` : "";
}
