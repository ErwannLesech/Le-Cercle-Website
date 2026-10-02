/*
  Textes de la DA « Saison 1 » (kit d'intégration d'Aton, 2026-10-01), en français et en anglais.
  Les deux objets ont la MÊME forme : `daEn` est typé sur `daFr`, une clé oubliée dans une langue ne compile pas.
  Ils sont ajoutés aux dictionnaires sous `t.da` (cf. i18n/translations.ts). Les libellés déjà présents
  ailleurs (nav, ladderPage, teams…) ne sont pas dupliqués ici.
*/

export const daFr = {
  breadcrumb: "Fil d’Ariane",
  scrollHint: "Défiler",
  connectedWithDiscord: "Connecté avec Discord",
  myProfile: "Mon profil joueur",
  footerCommunity: "La communauté",
  footerSeason: "Saison 1 · Le sceau rouge",
  gongLabel: "Frapper le gong",
  gongHint: "Frappe le gong",
  viewAll: "Voir tout →",
  close: "Réduire",

  teamStatus: { active: "Active", forming: "En formation", recruiting: "Recrute" },
  teamFilters: { all: "Toutes", active: "Actives", forming: "En formation", recruiting: "Recrutent" },
  teamFilterLabel: "Filtrer les équipes par statut",
  viewRoster: "Voir le roster %s",
  futureTeamTitle: "Ta future équipe",
  futureTeamCopy: "Monte ton roster avec nous",
  openSeat: "À pourvoir →",
  fullTeamPage: "Fiche complète de l’équipe →",
  substituteRole: "Remplaçant",

  fiche: {
    dialog: "Fiche de %s",
    member: "Membre du Cercle",
    presentation: "Présentation",
    socials: "Réseaux",
    preview: "Aperçu de ta fiche publique",
  },

  recruitForm: { openRoles: "Postes ouverts", role: "Poste :" },

  partners: {
    eyebrow: "Devenir partenaire",
    title: "Associe ta marque au cercle",
    copy: "Visibilité sur nos contenus, nos maillots et nos événements, auprès d’une communauté esport engagée.",
    cta: "Nous contacter",
    points: [
      { title: "Contenus", text: "Stream, vidéos et réseaux sociaux." },
      { title: "Maillots et visuels", text: "Ton logo sur nos tenues et nos annonces." },
      { title: "Événements", text: "Tournois et soirées communauté à ton nom." },
    ],
  },

  ladder: {
    tabPlayers: "Joueurs",
    tabTeams: "Équipes",
    tabsLabel: "Type de classement",
    teamsWaiting: "%s apparaîtront ici dès leurs premiers LP.",
  },

  events: {
    emptyEyebrow: "Prochainement",
    emptyCopy: "Les dates sont annoncées en premier sur le Discord. Rejoins-le pour ne rater aucun rendez-vous.",
    emptyCta: "Être prévenu sur Discord",
  },

  /** Hero de chaque page intérieure : sur-titre et chapô (kit, page par page). */
  heroes: {
    news: { eyebrow: "Le journal du cercle", lede: "Résultats, annonces, coulisses : tout ce qui se passe dans le cercle." },
    events: {
      eyebrow: "Calendrier",
      lede: "Tournois internes, soirées communauté, scrims ouverts : les rendez-vous du cercle.",
    },
    teams: { eyebrow: "Nos rosters", lede: "Chaque bannière est une équipe. Il y en aura toujours une de plus." },
    ladder: {
      eyebrow: "SoloQ · Saison 1",
      lede: "Comme les carpes qui remontent la cascade pour devenir dragon : chaque LP te rapproche du sommet.",
    },
    creators: { eyebrow: "Programme créateurs", lede: "Streamers, vidéastes, artistes : ils font vivre le cercle en dehors du jeu." },
    partners: {
      eyebrow: "Nos partenaires",
      lede: "Ils soutiennent le cercle et grandissent avec lui. Un pont entre ta marque et notre communauté.",
    },
    recruitment: {
      eyebrow: "Recrutement ouvert",
      lede: "Le cercle recrute, structure et invente. Passe la porte : ce chapitre attend ceux qui voudront le tracer.",
    },
    account: {
      eyebrow: "Compte / Paramètres",
      title: "Mon compte",
      lede: "Ta fiche joueur, tes comptes de jeu et tes préférences. Tout est facultatif : un bloc vide n’apparaît pas sur ta fiche publique.",
    },
  },
};

export const daEn: typeof daFr = {
  breadcrumb: "Breadcrumb",
  scrollHint: "Scroll",
  connectedWithDiscord: "Signed in with Discord",
  myProfile: "My player profile",
  footerCommunity: "The community",
  footerSeason: "Season 1 · The red seal",
  gongLabel: "Strike the gong",
  gongHint: "Strike the gong",
  viewAll: "See all →",
  close: "Collapse",

  teamStatus: { active: "Active", forming: "Forming", recruiting: "Recruiting" },
  teamFilters: { all: "All", active: "Active", forming: "Forming", recruiting: "Recruiting" },
  teamFilterLabel: "Filter teams by status",
  viewRoster: "View the %s roster",
  futureTeamTitle: "Your future team",
  futureTeamCopy: "Build your roster with us",
  openSeat: "Open seat →",
  fullTeamPage: "Full team page →",
  substituteRole: "Substitute",

  fiche: {
    dialog: "%s’s profile",
    member: "Member of Le Cercle",
    presentation: "About",
    socials: "Socials",
    preview: "Preview of your public profile",
  },

  recruitForm: { openRoles: "Open roles", role: "Role:" },

  partners: {
    eyebrow: "Become a partner",
    title: "Tie your brand to the circle",
    copy: "Visibility across our content, our jerseys and our events, in front of an engaged esports community.",
    cta: "Get in touch",
    points: [
      { title: "Content", text: "Stream, videos and social media." },
      { title: "Jerseys and visuals", text: "Your logo on our outfits and announcements." },
      { title: "Events", text: "Tournaments and community nights in your name." },
    ],
  },

  ladder: {
    tabPlayers: "Players",
    tabTeams: "Teams",
    tabsLabel: "Ranking type",
    teamsWaiting: "%s will appear here as soon as they earn their first LP.",
  },

  events: {
    emptyEyebrow: "Coming soon",
    emptyCopy: "Dates are announced on Discord first. Join to never miss a meeting point.",
    emptyCta: "Get notified on Discord",
  },

  heroes: {
    news: { eyebrow: "The circle’s journal", lede: "Results, announcements, behind the scenes: everything happening in the circle." },
    events: {
      eyebrow: "Calendar",
      lede: "Internal tournaments, community nights, open scrims: the circle’s meeting points.",
    },
    teams: { eyebrow: "Our rosters", lede: "Every banner is a team. There will always be one more." },
    ladder: {
      eyebrow: "SoloQ · Season 1",
      lede: "Like the carp swimming up the waterfall to become a dragon: every LP brings you closer to the top.",
    },
    creators: { eyebrow: "Creator programme", lede: "Streamers, video makers, artists: they bring the circle to life beyond the game." },
    partners: {
      eyebrow: "Our partners",
      lede: "They back the circle and grow with it. A bridge between your brand and our community.",
    },
    recruitment: {
      eyebrow: "Recruitment open",
      lede: "The circle is recruiting, building and inventing. Step through the door: this chapter waits for those who will draw it.",
    },
    account: {
      eyebrow: "Account / Settings",
      title: "My account",
      lede: "Your player profile, your game accounts and your preferences. Everything is optional: an empty block does not appear on your public profile.",
    },
  },
};
