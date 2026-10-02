import { championLabel, queueRankLabel, rankFor, rankLabel, winRatePercent, type RankedEntry, type RiotAccount } from "@/data/riot";
import {
  localizedPlayer,
  mainAccount,
  playerSocials,
  signatureChampions,
  type Player,
  type PlayerSocialNetwork,
  type Team,
} from "@/data/teams";
import type { Locale } from "@/i18n/translations";

/*
  Modèle de la fiche joueur (kit d'intégration d'Aton : js/fiche-adapter.js, « toFiche »).

  Le kit propose de convertir la réponse de /api/teams/:slug en un modèle plat ; ici la conversion est typée sur
  l'API réelle (`Player`, `RiotAccount`) et les noms de champs sont donc fixés par TypeScript plutôt que par un
  objet FIELDS. Le modèle et les règles d'affichage sont ceux du kit :
    - un bloc vide n'est pas affiché ;
    - une file sans donnée affiche « Non classé » ;
    - une fiche totalement vide affiche « Cette fiche sera complétée prochainement. ».
  Le récit propre au site (phrase signature, moment marquant, arrivée au Cercle) reste, lui aussi, facultatif.
*/

export type FicheQueue = {
  tier: string;
  lp: number;
  wins: number;
  losses: number;
  winrate: number | null;
  emblemUrl: string | null;
};

export type FicheChampion = { label: string; iconUrl: string | null };

export type FicheAccount = {
  id: string;
  level: number | null;
  iconUrl: string | null;
  inGame: boolean;
  solo: FicheQueue | null;
  flex: FicheQueue | null;
};

export type Fiche = {
  name: string;
  avatar: string | null;
  country: string | null;
  certified: boolean;
  joinedOn: string | null;
  position: string;
  team: { name: string; slug: string; color: string | null; logoUrl: string | null } | null;
  quote: string | null;
  bio: string | null;
  highlight: string | null;
  arrival: string | null;
  sig: FicheChampion[];
  recent: FicheChampion[];
  accounts: FicheAccount[];
  socials: { network: PlayerSocialNetwork; url: string }[];
};

export type FicheLabels = { positions: Record<string, string>; tiers: Record<string, string> };

const RECENT_LIMIT = 5;

function toQueue(entry: RankedEntry | null, tiers: Record<string, string>): FicheQueue | null {
  if (!entry) return null;
  const tier = queueRankLabel(entry, tiers);
  if (!tier) return null;
  return {
    tier,
    lp: entry.league_points,
    wins: entry.wins,
    losses: entry.losses,
    winrate: winRatePercent(entry),
    emblemUrl: entry.emblem_url,
  };
}

function toAccount(account: RiotAccount, labels: FicheLabels): FicheAccount {
  return {
    id: account.riot_id,
    level: account.summoner_level,
    iconUrl: account.profile_icon_url,
    inGame: account.is_in_game,
    solo: toQueue(rankFor(account, "soloq"), labels.tiers),
    flex: toQueue(rankFor(account, "flex"), labels.tiers),
  };
}

export function toFiche(player: Player, team: Team | null, locale: Locale, labels: FicheLabels): Fiche {
  const { description, quote, highlight, arrival } = localizedPlayer(player, locale);
  const main = mainAccount(player);
  return {
    name: player.handle,
    avatar: player.avatar_url ?? main?.profile_icon_url ?? null,
    country: player.country,
    certified: player.is_approved,
    joinedOn: player.joined_on,
    position: labels.positions[player.position] ?? labels.positions.other ?? player.position,
    team: team
      ? { name: team.name, slug: team.slug, color: team.color, logoUrl: team.logo_url }
      : player.team_name
        ? { name: player.team_name, slug: "", color: null, logoUrl: null }
        : null,
    quote,
    bio: description,
    highlight,
    arrival,
    sig: signatureChampions(player).map((champion) => ({ label: champion.label, iconUrl: champion.icon_url })),
    recent: (main?.recent_champions ?? []).slice(0, RECENT_LIMIT).map((champion) => ({
      label: championLabel(champion.name, String(champion.id)),
      iconUrl: champion.icon_url,
    })),
    accounts: player.accounts.map((account) => toAccount(account, labels)),
    socials: playerSocials(player),
  };
}

/** Sous-titre « TOP · TEAM OMEGA » (kit : ficheSubtitle). Vide si ni poste ni équipe. */
export const ficheSubtitle = (fiche: Pick<Fiche, "position" | "team">): string =>
  [fiche.position, fiche.team?.name].filter(Boolean).join(" · ").toUpperCase();

/** Vrai si la fiche n'a rien à montrer au-delà de l'en-tête (→ « Cette fiche sera complétée prochainement. »). */
export const isFicheEmpty = (fiche: Fiche): boolean =>
  !fiche.quote &&
  !fiche.bio &&
  !fiche.highlight &&
  !fiche.arrival &&
  fiche.sig.length === 0 &&
  fiche.recent.length === 0 &&
  fiche.accounts.length === 0 &&
  fiche.socials.length === 0;

/** Palier du compte principal pour l'infobulle des cartes (réutilise le libellé du classement). */
export const mainRankLabel = (player: Player, tiers: Record<string, string>): string | null => {
  const account = mainAccount(player);
  return account ? rankLabel(account, tiers) : null;
};
