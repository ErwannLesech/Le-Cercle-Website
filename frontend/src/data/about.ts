import type { Locale } from "@/i18n/translations";

/*
  Contenu éditorial de l'accueil : manifeste, histoire, staff (décision développeur du
  2026-09-25, à valider avec le client — ajout au DAT, aucune administration : ce
  fichier fait foi, Option A du CMS). Les textes ci-dessous sont PROVISOIRES : à
  remplacer par ceux d'Aton. Une section sans contenu disparaît de l'accueil.
*/

export type Bilingual = { fr: string; en: string };
export const pick = (text: Bilingual, locale: Locale) => text[locale];

export const MANIFESTO: Bilingual = {
  fr: "Le Cercle n'est pas une ligne dans un tableau de résultats. C'est un endroit où l'on joue ensemble, où l'on progresse ensemble, et où chaque membre compte autant que le roster. Un cercle n'a ni début ni fin : il ne demande qu'à s'agrandir.",
  en: "Le Cercle is not a line in a results table. It is a place where we play together, improve together, and where every member counts as much as the roster. A circle has no beginning and no end: it only asks to grow.",
};

export type Chapter = {
  /** Repère facultatif (« 2024 », « Été 2025 »…) : affiché tel quel s'il est renseigné. */
  when?: string;
  title: Bilingual;
  text: Bilingual;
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
  },
];

export type StaffMember = {
  name: string;
  role: Bilingual;
  note?: Bilingual;
  /** Adresse d'une photo ; à défaut, les initiales. */
  avatar?: string;
};

export const STAFF: StaffMember[] = [
  {
    name: "Aton",
    role: { fr: "Fondateur", en: "Founder" },
    note: { fr: "À l'origine du Cercle.", en: "Behind Le Cercle." },
  },
  {
    name: "R-One",
    role: { fr: "Développeur", en: "Developer" },
    note: { fr: "Construit et fait vivre le site.", en: "Builds and runs the website." },
  },
];

/** Libellés propres à l'accueil (le reste des textes du site est dans i18n/translations.ts). */
export const HOME_COPY = {
  latestNews: { fr: "Dernière actu", en: "Latest news" },
  figures: {
    label: { fr: "Le Cercle en chiffres", en: "Le Cercle in numbers" },
    teams: { fr: "Équipes", en: "Teams" },
    players: { fr: "Joueurs", en: "Players" },
    events: { fr: "Événements", en: "Events" },
    creators: { fr: "Créateurs", en: "Creators" },
  },
  about: {
    title: { fr: "La structure", en: "The structure" },
    history: { fr: "Notre histoire", en: "Our story" },
    staff: { fr: "Le staff", en: "The staff" },
    chapter: { fr: "Chapitre", en: "Chapter" },
  },
  ladder: {
    inGame: { fr: "en partie", en: "in game" },
  },
} satisfies Record<string, unknown>;
