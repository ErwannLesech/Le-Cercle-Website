// Données factices en attendant l'API FastAPI réelle (rafraîchissement Riot, événements, etc.).
// Les actualités, elles, viennent déjà de l'API : cf. data/posts.ts.
export type Localized = { fr: string; en: string };
export type EventItem = {
  id: string;
  day: string;
  month: string;
  title: Localized;
  game: string;
  status: "upcoming" | "open";
  startsAt: string;
};
export type LadderEntry = {
  rank: number;
  initials: string;
  handle: string;
  tier: string;
  lp: number;
  wins: number;
  losses: number;
  winrate: number;
  streak: string;
  champions: string[];
  live?: boolean;
};
export type Creator = { id: string; initials: string; handle: string; game: string; live: boolean; url: string };
export type Partner = { id: string; name: string };

const wait = <T,>(data: T) => new Promise<T>((resolve) => setTimeout(() => resolve(data), 180));

const events: EventItem[] = [
  {
    id: "e1",
    day: "24",
    month: "SEP",
    title: { fr: "Le Cercle Open — Qualifier #2", en: "Le Cercle Open — Qualifier #2" },
    game: "League of Legends",
    status: "open",
    startsAt: "2026-09-24T19:00:00+02:00",
  },
  {
    id: "e2",
    day: "02",
    month: "OCT",
    title: { fr: "SoloQ Community Night", en: "SoloQ Community Night" },
    game: "League of Legends",
    status: "upcoming",
    startsAt: "2026-10-02T20:30:00+02:00",
  },
  {
    id: "e3",
    day: "11",
    month: "OCT",
    title: { fr: "Ascension — Phase de groupes", en: "Ascension — Group Stage" },
    game: "League of Legends",
    status: "upcoming",
    startsAt: "2026-10-11T18:00:00+02:00",
  },
];

const ladder: LadderEntry[] = [
  {
    rank: 1,
    initials: "VX",
    handle: "Vexalis",
    tier: "Master",
    lp: 684,
    wins: 142,
    losses: 91,
    winrate: 61,
    streak: "W4",
    champions: ["AZ", "OR", "SY", "TL", "VN"],
    live: true,
  },
  {
    rank: 2,
    initials: "NL",
    handle: "Nolane",
    tier: "Diamond I",
    lp: 92,
    wins: 118,
    losses: 84,
    winrate: 58,
    streak: "W2",
    champions: ["KS", "LE", "LB", "AK", "HR"],
  },
  {
    rank: 3,
    initials: "MR",
    handle: "Mireva",
    tier: "Diamond I",
    lp: 71,
    wins: 96,
    losses: 73,
    winrate: 57,
    streak: "L1",
    champions: ["JN", "TH", "NM", "RL", "BR"],
  },
  {
    rank: 4,
    initials: "SL",
    handle: "Solenne",
    tier: "Diamond II",
    lp: 44,
    wins: 121,
    losses: 102,
    winrate: 54,
    streak: "W1",
    champions: ["KS", "AZ", "OR", "SY", "TL"],
  },
  {
    rank: 5,
    initials: "KA",
    handle: "Kaelis",
    tier: "Emerald II",
    lp: 88,
    wins: 89,
    losses: 78,
    winrate: 53,
    streak: "W3",
    champions: ["VN", "LB", "AK", "HR", "JN"],
  },
];

const creators: Creator[] = [
  { id: "c1", initials: "MY", handle: "Mayu", game: "League of Legends", live: true, url: "https://twitch.tv" },
  { id: "c2", initials: "NO", handle: "Noxen", game: "Teamfight Tactics", live: false, url: "https://twitch.tv" },
  { id: "c3", initials: "EL", handle: "Elyria", game: "Valorant", live: false, url: "https://twitch.tv" },
  { id: "c4", initials: "SA", handle: "Saan", game: "League of Legends", live: false, url: "https://twitch.tv" },
];

const partners: Partner[] = ["KAIRO", "NEXUS", "ORBITAL", "PULSE", "VERTEX", "NORTH"].map((name, id) => ({
  id: String(id),
  name,
}));

export const getEvents = () => wait(events);
export const getLadder = () => wait(ladder);
export const getCreators = () => wait(creators);
export const getPartners = () => wait(partners);
