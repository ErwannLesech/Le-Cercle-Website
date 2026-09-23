import type { LinePosition } from "@/data/teams";

/*
  Poste(s) habituel(s) d'un champion, par identifiant Riot interne (ex.
  "MonkeyKing", "KSante" — le même format que `champion_name`). Sert UNIQUEMENT
  à ranger de façon déterministe les participants d'une partie en cours que l'on
  ne peut pas identifier autrement (cf. LiveTiles.tsx) : Riot ne renvoie le poste
  d'AUCUN participant en partie en cours, contrairement à l'historique. Cette
  liste est une approximation du méta (certains champions se jouent à plusieurs
  postes) — un ordre plausible plutôt qu'une vérité absolue, à ajuster au fil
  des sorties de champions.
*/
const TOP: string[] = [
  "Aatrox", "Camille", "Chogath", "Darius", "DrMundo", "Fiora", "Gangplank", "Garen",
  "Gnar", "Gwen", "Illaoi", "Irelia", "Jax", "Jayce", "Kayle", "Kennen", "Kled", "KSante",
  "Malphite", "Mordekaiser", "Nasus", "Olaf", "Ornn", "Pantheon", "Poppy", "Quinn",
  "Renekton", "Riven", "Rumble", "Sett", "Shen", "Singed", "Sion", "Skarner", "TahmKench",
  "Teemo", "Trundle", "Tryndamere", "Urgot", "Vladimir", "Volibear", "Warwick",
  "MonkeyKing", "Yorick", "Yone", "Kayn", "Sylas", "Shyvana",
];

const JUNGLE: string[] = [
  "Amumu", "Belveth", "Briar", "Diana", "Ekko", "Elise", "Evelynn", "Fiddlesticks",
  "Gragas", "Graves", "Hecarim", "Ivern", "JarvanIV", "Karthus", "Kayn", "Khazix",
  "Kindred", "LeeSin", "Lillia", "MasterYi", "Nidalee", "Nocturne", "Nunu", "Olaf",
  "Poppy", "Rammus", "RekSai", "Rengar", "Sejuani", "Shaco", "Shyvana", "Skarner",
  "Trundle", "Udyr", "Vi", "Viego", "Volibear", "Warwick", "MonkeyKing", "XinZhao",
  "Zac", "Taliyah",
];

const MID: string[] = [
  "Ahri", "Akali", "Akshan", "Anivia", "Annie", "AurelionSol", "Aurora", "Azir",
  "Cassiopeia", "Corki", "Diana", "Ekko", "Fizz", "Galio", "Heimerdinger", "Hwei",
  "Irelia", "Kassadin", "Katarina", "Leblanc", "Lissandra", "Lux", "Malzahar", "Naafiri",
  "Neeko", "Orianna", "Qiyana", "Ryze", "Smolder", "Swain", "Sylas", "Syndra", "Taliyah",
  "Talon", "TwistedFate", "Veigar", "Vex", "Viktor", "Vladimir", "Xerath", "Yasuo",
  "Yone", "Zed", "Zoe", "Ziggs",
];

const ADC: string[] = [
  "Aphelios", "Ashe", "Caitlyn", "Corki", "Draven", "Ezreal", "Jhin", "Jinx", "Kaisa",
  "Kalista", "KogMaw", "Lucian", "MissFortune", "Nilah", "Samira", "Senna", "Sivir",
  "Smolder", "Tristana", "Twitch", "Varus", "Vayne", "Xayah", "Zeri", "Ziggs",
];

const SUPPORT: string[] = [
  "Alistar", "Bard", "Blitzcrank", "Braum", "Brand", "Janna", "Karma", "Leona", "Lulu",
  "Lux", "Maokai", "Milio", "Morgana", "Nami", "Nautilus", "Neeko", "Pantheon", "Pyke",
  "Rakan", "Rell", "Renata", "Senna", "Seraphine", "Shen", "Sona", "Soraka", "Swain",
  "TahmKench", "Taric", "Thresh", "Velkoz", "Xerath", "Yuumi", "Zilean", "Zyra",
];

const ROLE_BUCKETS: [LinePosition, string[]][] = [
  ["top", TOP],
  ["jungle", JUNGLE],
  ["mid", MID],
  ["adc", ADC],
  ["support", SUPPORT],
];

const CHAMPION_ROLES: Record<string, LinePosition[]> = {};
for (const [role, champions] of ROLE_BUCKETS) {
  for (const champion of champions) {
    (CHAMPION_ROLES[champion] ??= []).push(role);
  }
}

/** Postes plausibles d'un champion, par priorité — tableau vide si inconnu (ex. nouveau champion). */
export function championRoleCandidates(championName: string | null): LinePosition[] {
  if (!championName) return [];
  return CHAMPION_ROLES[championName] ?? [];
}
