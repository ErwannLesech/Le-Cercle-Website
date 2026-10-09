import type { Locale } from "@/i18n/translations";

/*
  Contenu éditorial de l'accueil : valeurs, histoire, organigramme (décision développeur du
  2026-09-25, à valider avec le client - ajout au DAT, aucune administration : ce
  fichier fait foi, Option A du CMS). Les textes ci-dessous sont PROVISOIRES : à
  remplacer par ceux d'Aton. Une section sans contenu disparaît de l'accueil.
*/

export type Bilingual = { fr: string; en: string };
export const pick = (text: Bilingual, locale: Locale) => text[locale];

export type Value = Bilingual;

/** Les trois valeurs de la structure, en trois mots dans le Hero (à valider avec Aton). */
export const VALUES: Value[] = [
  { fr: "Focus", en: "Focus" },
  { fr: "Respect", en: "Respect" },
  { fr: "Détermination", en: "Determination" },
];

export type Chapter = {
  /** Repère facultatif (« 2024 », « Été 2025 »…) : affiché tel quel s'il est renseigné. */
  when?: string;
  title: Bilingual;
  text: Bilingual;
  /** Chapitre encore ouvert (« La suite s'écrit avec toi ») : pastille en pointillés rouges dans la frise. */
  open?: boolean;
};

export const HISTORY: Chapter[] = [
  {
    title: { fr: "Une idée", en: "An idea" },
    text: {
      fr: "Tout part d'une envie simple : réunir des joueurs qui veulent progresser sans se prendre trop au sérieux, et sans jamais lâcher l'ambition.",
      en: "It all starts with a simple wish: bring together players who want to improve without taking themselves too seriously, and without ever dropping the ambition.",
    },
  },
  {
    title: { fr: "Un premier roster", en: "A first roster" },
    text: {
      fr: "Les premiers joueurs se retrouvent, les premières équipes se forment, et les premiers scrims donnent le ton : exigeant, mais toujours ensemble.",
      en: "The first players find each other, the first teams take shape, and the first scrims set the tone: demanding, but always together.",
    },
  },
  {
    title: { fr: "Une communauté", en: "A community" },
    text: {
      fr: "Créateurs, partenaires et joueurs de la communauté rejoignent le cercle. Les événements et le classement interne en deviennent le point de rendez-vous.",
      en: "Creators, partners and community players join the circle. Events and the internal ladder become its meeting point.",
    },
  },
  {
    title: { fr: "La suite s'écrit avec toi", en: "What comes next is written with you" },
    text: {
      fr: "Le Cercle recrute, structure et invente. Ce chapitre-là n'est pas écrit : il attend ceux qui voudront le tracer.",
      en: "Le Cercle is recruiting, structuring and inventing. This chapter is not written yet: it waits for those who want to draw it.",
    },
    open: true,
  },
];

export type OrgMember = {
  name?: string;
  role: Bilingual;
  /** Poste à pourvoir : affiché en pointillés, avec un lien vers le recrutement. */
  vacant?: boolean;
  /** Adresse d'une photo ; à défaut, les initiales. */
  avatar?: string;
  /** Responsable du pôle : pastille plus grande, affichée en premier. */
  lead?: boolean;
};

export type OrgBranch = { title: Bilingual; members: OrgMember[] };

/*
  Organigramme (provisoire, à remplacer par celui d'Aton) : la direction à deux têtes, puis un
  pôle par branche. Un pôle sans membre disparaît ; un poste `vacant` invite à candidater (renseigner
  `name` pour le pourvoir). Pôle technique retiré à la demande d'Erwann (2026-10-02).
*/
export const ORG_HEADS: OrgMember[] = [
  { name: "Aton", role: { fr: "Fondateur · Co-CEO", en: "Founder · Co-CEO" } },
  { name: "Kerrigan", role: { fr: "Co-CEO", en: "Co-CEO" } },
];

export const ORG_BRANCHES: OrgBranch[] = [
  {
    title: { fr: "Recrutement", en: "Recruitment" },
    members: [
      { role: { fr: "Chef recruteur", en: "Head recruiter" }, vacant: true, lead: true },
      { role: { fr: "Recruteur", en: "Recruiter" }, vacant: true },
    ],
  },
  {
    title: { fr: "Management", en: "Management" },
    members: [
      { role: { fr: "Chef manager", en: "Head manager" }, vacant: true, lead: true },
      { role: { fr: "Manager", en: "Manager" }, vacant: true },
    ],
  },
  {
    title: { fr: "Communauté", en: "Community" },
    members: [{ role: { fr: "Community manager", en: "Community manager" }, vacant: true, lead: true }],
  },
];

/** Libellés propres à l'accueil (le reste des textes du site est dans i18n/translations.ts). */
export const HOME_COPY = {
  latestNews: { fr: "Dernière actu", en: "Latest news" },
  spotlight: {
    label: { fr: "À la une", en: "Spotlight" },
    seeNews: { fr: "Lire l'actu", en: "Read the news" },
    live: { fr: "Regarder le live", en: "Watch live" },
    closeLive: { fr: "Fermer le lecteur", en: "Close player" },
  },
  values: { label: { fr: "Nos valeurs", en: "Our values" } },
  teams: {
    title: { fr: "Nos équipes", en: "Our teams" },
    count: { fr: "équipes", en: "teams" },
  },
  figures: {
    label: { fr: "Le Cercle en chiffres", en: "Le Cercle in numbers" },
    teams: { fr: "Équipes", en: "Teams" },
    players: { fr: "Joueurs", en: "Players" },
    accounts: { fr: "Comptes classés", en: "Ranked accounts" },
    events: { fr: "Événements", en: "Events" },
    creators: { fr: "Créateurs", en: "Creators" },
    teamsHint: { fr: "Rosters engagés sous nos couleurs", en: "Rosters playing under our colours" },
    playersHint: { fr: "Joueurs réunis dans le cercle", en: "Players gathered in the circle" },
    accountsHint: { fr: "Comptes suivis sur le classement SoloQ", en: "Accounts tracked on the SoloQ ladder" },
    eventsHint: { fr: "Tournois et rendez-vous organisés", en: "Tournaments and gatherings organised" },
    creatorsHint: { fr: "Voix et visages de la communauté", en: "Voices and faces of the community" },
  },
  about: {
    title: { fr: "La structure", en: "The structure" },
    history: { fr: "Notre histoire", en: "Our story" },
    org: { fr: "Organigramme", en: "Organisation" },
    chapter: { fr: "Chapitre", en: "Chapter" },
    historyHint: { fr: "Passe sur un chapitre pour lire son histoire.", en: "Hover a chapter to read its story." },
    vacant: { fr: "À pourvoir", en: "Open position" },
  },
  ladder: {
    inGame: { fr: "en partie", en: "in game" },
    teamPodium: { fr: "Podium des équipes", en: "Team podium" },
    playerPodium: { fr: "Podium des joueurs", en: "Player podium" },
    cumulated: { fr: "LP cumulés", en: "total LP" },
    teamPodiumHelp: {
      fr: "Master 0 LP sert de zéro. Le compte principal de chaque joueur classé rapporte ses LP à partir de Master, et un total négatif en dessous (Diamant I 10 LP = -90). Un joueur non classé ne compte pas.",
      en: "Master 0 LP is the zero point. Each ranked player's main account scores its LP from Master up, and a negative total below it (Diamond I 10 LP = -90). Unranked players don't count.",
    },
  },
  spotlight2: {
    all: { fr: "Tout voir", en: "See all" },
    news: { fr: "Actualité", en: "News" },
    event: { fr: "Event", en: "Event" },
    live: { fr: "En direct", en: "Live" },
    allNews: { fr: "Toutes les actualités →", en: "All the news →" },
    allEvents: { fr: "Tous les events →", en: "All events →" },
    comingSoon: { fr: "Prochainement", en: "Coming soon" },
    discordAlert: { fr: "Être prévenu sur Discord", en: "Get notified on Discord" },
    tickerLabel: { fr: "À la une", en: "Featured" },
  },
  teamsRow: {
    previous: { fr: "Équipes précédentes", en: "Previous teams" },
    next: { fr: "Équipes suivantes", en: "Next teams" },
    tail: { fr: "et ce n’est qu’un début", en: "and this is only the beginning" },
  },
  recruit: {
    eyebrow: { fr: "Recrutement · Rejoins l’aventure", en: "Recruitment · Join the adventure" },
    titleTop: { fr: "Fais grandir", en: "Help grow" },
    titleBottom: { fr: "le Cercle", en: "the Circle" },
  },
  partnersStrip: {
    title: { fr: "Partenaires", en: "Partners" },
  },
} satisfies Record<string, unknown>;
