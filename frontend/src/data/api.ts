// Données factices en attendant l'API FastAPI réelle (rafraîchissement Riot, événements, etc.).
// Les actualités et les partenaires, eux, viennent déjà de l'API : cf. data/posts.ts et data/partners.ts.
export type Localized = { fr: string; en: string };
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

const wait = <T,>(data: T) => new Promise<T>((resolve) => setTimeout(() => resolve(data), 180));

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

export const getLadder = () => wait(ladder);
