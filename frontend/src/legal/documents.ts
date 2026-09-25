import type { Locale } from "@/i18n/translations";
import { LEGAL_ENTITY as E, RETENTION, TODO } from "./entity";
import { RIOT_LEGAL_DISCLAIMER } from "./riotDisclaimer";

/*
  Textes des pages légales, FR et EN. Ils décrivent ce que le site fait
  RÉELLEMENT aujourd'hui (Lot 1) : chaque affirmation sur les données collectées
  renvoie à du code (cf. docs/legal.md, tableau « Ce que le site collecte »). Si le
  site change (analytics, boutique, nouveau champ…), ces textes changent avec lui
  — et `LEGAL_VERSION` (entity.ts) avec eux.

  Un paragraphe est une chaîne ; une liste est un tableau de chaînes.
*/
export type LegalKind = "notice" | "terms" | "privacy" | "cookies";
export type LegalBlock = string | string[];
export type LegalSection = { id: string; title: string; body: LegalBlock[] };
export type LegalDocument = { title: string; intro: string; sections: LegalSection[] };

export const LEGAL_PATHS: Record<LegalKind, string> = {
  notice: "/mentions-legales",
  terms: "/cgu",
  privacy: "/confidentialite",
  cookies: "/cookies",
};

/** Ordre d'affichage dans le pied de page (et de `t.legalLinks`). */
export const LEGAL_ORDER: LegalKind[] = ["notice", "terms", "privacy", "cookies"];

const hostLine = () =>
  `${E.host.name}, ${E.host.address}${E.host.phone ? `, ${E.host.phone}` : ""}${E.host.website ? ` — ${E.host.website}` : ""}`;

/* ------------------------------------------------------------------ FR */

const fr: Record<LegalKind, LegalDocument> = {
  notice: {
    title: "Mentions légales",
    intro: "Informations légales relatives au site de Le Cercle et à son éditeur, en application de la loi du 21 juin 2004 pour la confiance dans l’économie numérique (LCEN).",
    sections: [
      {
        id: "editeur",
        title: "Éditeur du site",
        body: [
          [
            `Nom du site : ${E.siteName}`,
            `Forme juridique : ${E.legalForm}`,
            `Dénomination : ${E.legalName}`,
            `Siège : ${E.address}`,
            `Immatriculation : ${E.registration}`,
            ...(E.vatNumber ? [`TVA intracommunautaire : ${E.vatNumber}`] : []),
            `Contact : ${E.contactEmail}`,
          ],
          `Directeur de la publication : ${E.publicationDirector}.`,
        ],
      },
      {
        id: "conception",
        title: "Conception et développement",
        body: [`Site conçu et développé par ${E.developer}.`],
      },
      {
        id: "hebergeur",
        title: "Hébergeur",
        body: [`Le site est hébergé par : ${hostLine()}.`],
      },
      {
        id: "propriete",
        title: "Propriété intellectuelle",
        body: [
          "Le nom « Le Cercle », son logo, les illustrations, les textes et la mise en page du site sont la propriété de leur éditeur ou de leurs auteurs, sauf mention contraire. Toute reproduction ou réutilisation sans autorisation écrite préalable est interdite.",
          "Les logos, noms et visuels des partenaires, des équipes et des créateurs appartiennent à leurs titulaires respectifs et ne sont affichés que pour les présenter.",
        ],
      },
      {
        id: "riot",
        title: "Riot Games",
        body: [
          "Le Cercle utilise l’API publique de Riot Games pour afficher les classements et les statistiques de jeu. League of Legends et Riot Games sont des marques de Riot Games, Inc.",
          RIOT_LEGAL_DISCLAIMER,
        ],
      },
      {
        id: "responsabilite",
        title: "Responsabilité",
        body: [
          "L’éditeur s’efforce de fournir des informations exactes et à jour, mais ne peut garantir l’absence d’erreur ni la disponibilité permanente du site. Les classements et statistiques proviennent de l’API Riot Games et peuvent être en retard, incomplets ou indisponibles.",
          "Les liens vers des sites tiers (réseaux sociaux, plateformes de streaming, partenaires) sont fournis à titre d’information ; l’éditeur n’est pas responsable de leur contenu.",
        ],
      },
      {
        id: "donnees",
        title: "Données personnelles",
        body: [
          "Le traitement des données personnelles est décrit dans la politique de confidentialité, et l’usage des cookies et stockages locaux dans la page Cookies.",
        ],
      },
      {
        id: "droit",
        title: "Droit applicable",
        body: ["Le site est soumis au droit français. En cas de litige, et à défaut de résolution amiable, les tribunaux français sont compétents."],
      },
    ],
  },

  terms: {
    title: "Conditions générales d’utilisation",
    intro: "Ces conditions encadrent l’utilisation du site de Le Cercle. En créant un compte ou en utilisant les services du site, tu les acceptes.",
    sections: [
      {
        id: "objet",
        title: "1. Objet",
        body: [
          "Le site présente la structure esport Le Cercle : actualités, événements, équipes, classement SoloQ, créateurs, partenaires et recrutement. Il est édité par la personne indiquée dans les mentions légales.",
        ],
      },
      {
        id: "acces",
        title: "2. Accès au site",
        body: [
          "La consultation du site est libre et gratuite ; aucun compte n’est nécessaire pour lire le contenu ni pour envoyer une candidature. L’éditeur peut suspendre ou modifier tout ou partie du site à tout moment, notamment pour maintenance.",
          "Les frais d’accès (connexion, matériel) restent à ta charge.",
        ],
      },
      {
        id: "compte",
        title: "3. Compte",
        body: [
          "Un compte se crée uniquement avec Discord : nous n’avons ni ton email ni de mot de passe. Il faut avoir au moins 15 ans, ou l’autorisation d’un parent ou tuteur légal.",
          "Tu es responsable de l’usage de ton compte Discord. Les informations issues de ton profil Discord (pseudo, photo, bannière) sont mises à jour à chaque connexion.",
          "Tu peux demander la suppression de ton compte à tout moment (voir la politique de confidentialité).",
        ],
      },
      {
        id: "conduite",
        title: "4. Règles de conduite",
        body: [
          "Tu t’engages à ne pas :",
          [
            "envoyer des candidatures ou informations fausses, injurieuses, discriminatoires ou usurpant l’identité d’un tiers ;",
            "tenter d’accéder aux parties non publiques du site, de le perturber ou de contourner ses limites techniques (envois automatisés, abus du bouton d’actualisation du classement, etc.) ;",
            "extraire massivement les données du site ou les réutiliser à des fins commerciales sans accord.",
          ],
          "En cas de manquement, l’éditeur peut refuser une candidature, suspendre ou supprimer un compte.",
        ],
      },
      {
        id: "classement",
        title: "5. Classement et comptes Riot",
        body: [
          "Le classement affiche les comptes League of Legends de la structure et de la communauté qui y figurent. Les données (rang, points, victoires et défaites, dernières parties) proviennent de l’API Riot Games ; elles sont indicatives et peuvent être en retard.",
          "Si ton compte y figure, tu peux demander à ce qu’il soit masqué ou retiré à tout moment.",
        ],
      },
      {
        id: "candidatures",
        title: "6. Candidatures",
        body: [
          "Envoyer une candidature n’engage ni le candidat ni Le Cercle et ne garantit aucune réponse. Les informations transmises sont partagées avec l’équipe de recrutement (voir la politique de confidentialité). Un candidat retenu au poste de créateur peut voir sa chaîne présentée sur la page Créateurs, avec son accord.",
        ],
      },
      {
        id: "pi",
        title: "7. Propriété intellectuelle",
        body: [
          "Les contenus du site sont protégés (voir les mentions légales). Les marques de Riot Games appartiennent à Riot Games, Inc. Ce site n’est ni approuvé ni sponsorisé par Riot Games.",
          "Le contenu que tu nous transmets (motivation d’une candidature, par exemple) reste le tien ; tu nous autorises uniquement à l’utiliser pour étudier ta demande.",
        ],
      },
      {
        id: "responsabilite",
        title: "8. Responsabilité",
        body: [
          "Le site est fourni « en l’état ». L’éditeur ne peut être tenu responsable des interruptions, erreurs de données Riot Games ou dommages indirects liés à l’utilisation du site, dans la limite permise par la loi. Rien dans ces conditions ne limite les droits que la loi reconnaît aux consommateurs.",
        ],
      },
      {
        id: "services-futurs",
        title: "9. Services à venir",
        body: [
          "Le coaching et la boutique ne sont pas ouverts. Avant leur lancement, des conditions spécifiques (conditions générales de vente, droit de rétractation, médiation de la consommation…) seront publiées et devront être acceptées pour toute commande.",
        ],
      },
      {
        id: "evolution",
        title: "10. Évolution des conditions",
        body: [
          "Ces conditions peuvent évoluer. La date de dernière mise à jour figure en haut de page ; en cas de changement important, les titulaires de compte en seront informés.",
        ],
      },
      {
        id: "droit",
        title: "11. Droit applicable et contact",
        body: [
          `Ces conditions sont soumises au droit français. Pour toute question : ${E.contactEmail}.`,
        ],
      },
    ],
  },

  privacy: {
    title: "Politique de confidentialité",
    intro: "Voici ce que Le Cercle collecte quand tu utilises le site, pourquoi, combien de temps, et comment exercer tes droits (RGPD).",
    sections: [
      {
        id: "responsable",
        title: "1. Responsable du traitement",
        body: [
          `${E.legalName} (${E.legalForm}), ${E.address}. Contact pour toute question sur tes données : ${E.privacyEmail}.`,
        ],
      },
      {
        id: "donnees",
        title: "2. Données collectées, finalités et durées",
        body: [
          "Visiter le site :",
          [
            "Aucun compte, aucun outil de mesure d’audience, aucune publicité, aucun cookie de suivi.",
            "Comme tout serveur web, l’hébergeur enregistre des journaux techniques (adresse IP, date, page demandée) pour la sécurité et le bon fonctionnement du site, conservés 12 mois au plus.",
          ],
          "Créer un compte (Discord) — base : ton consentement, donné à la création du compte :",
          [
            "Ton identifiant Discord, ton pseudo, l’adresse de ta photo de profil et de ta bannière : pour te connecter et t’identifier sur le site. Resynchronisés à chaque connexion.",
            "Ta langue et ton thème (jour/nuit) préférés, la date et la version des conditions acceptées.",
            "Nous ne recevons ni ton email, ni ton mot de passe, et n’avons aucun accès à tes serveurs ou messages Discord (permission « identify » uniquement).",
            "Durée : jusqu’à la suppression du compte.",
          ],
          "Envoyer une candidature (sans compte) — base : ton consentement, donné en cochant la case du formulaire :",
          [
            "Rôle recherché, pseudo ou Riot ID, moyen de contact (pseudo Discord ou email), lien (OP.GG, chaîne…), texte de motivation.",
            `Finalité : étudier ta candidature et te répondre. Durée : ${RETENTION.applicationMonths} mois, puis suppression automatique si elle n’aboutit pas ; si tu es retenu, tes données rejoignent le dossier de ton rôle.`,
            "Elles sont partagées avec l’équipe de recrutement par un salon Discord privé et par email.",
          ],
          "Classement et fiches joueurs — base : ton consentement pour un compte de la communauté ajouté à ta demande, l’intérêt légitime de la structure pour ses joueurs :",
          [
            "Riot ID, région, identifiant de compte Riot, rang, points, victoires/défaites, champions joués, historique des parties de nos comptes uniquement, et partie en cours.",
            "Les autres participants d’une partie (adversaires, coéquipiers hors Le Cercle) ne sont jamais identifiés ni enregistrés : seuls leur champion et leur équipe sont utilisés pour l’affichage d’une partie en cours.",
            "Pour les joueurs et staff : pseudo, poste, photo, pays, présentation, réseaux, parcours, saisis avec l’accord de la personne.",
            "Durée : tant que le compte ou la fiche est actif ; retrait à ta demande.",
          ],
          "Créateurs :",
          [
            "Pseudo, avatar, chaîne Twitch, autres réseaux, présentation : affichés publiquement avec l’accord du créateur. Le statut « en direct » est reçu de Twitch (EventSub), sans identifiant de spectateur.",
          ],
        ],
      },
      {
        id: "destinataires",
        title: "3. Destinataires et sous-traitants",
        body: [
          "Tes données ne sont ni vendues, ni louées, ni cédées à des tiers à des fins commerciales. Elles ne sont accessibles qu’aux personnes qui administrent le site et recrutent pour Le Cercle, et à ces prestataires techniques :",
          [
            `Hébergeur : ${E.host.name}.`,
            "Discord Inc. : connexion (OAuth) et notification privée de l’équipe de recrutement.",
            "Riot Games, Inc. : source des données de classement ; visuels de champions et d’icônes chargés depuis leurs serveurs.",
            "Twitch Interactive, Inc. : statut « en direct » des créateurs.",
            "Prestataire d’envoi d’emails (SMTP) : notifications de candidature à l’équipe.",
            "Google Fonts : polices de caractères du site (ton adresse IP est vue par Google au chargement de la page).",
            "YouTube, Vimeo, Twitch : lecteurs vidéo, chargés uniquement si tu cliques sur « Lire la vidéo ».",
          ],
        ],
      },
      {
        id: "transferts",
        title: "4. Transferts hors de l’Union européenne",
        body: [
          "Certains prestataires cités (Discord, Riot Games, Twitch, Google, YouTube) sont établis aux États-Unis. Ces transferts s’appuient sur les garanties prévues par le RGPD : décision d’adéquation (Data Privacy Framework) ou clauses contractuelles types.",
        ],
      },
      {
        id: "droits",
        title: "5. Tes droits",
        body: [
          "Tu peux à tout moment demander l’accès à tes données, leur rectification, leur suppression, leur portabilité, la limitation ou l’opposition à leur traitement, et retirer ton consentement (sans effet sur ce qui a été fait avant).",
          `Écris-nous à ${E.privacyEmail} en précisant ton pseudo Discord ou ton moyen de contact ; nous répondons sous un mois. Pour supprimer ton compte, une demande par email suffit : nous effaçons ton compte et les données associées.`,
          "Tu peux aussi introduire une réclamation auprès de la CNIL (cnil.fr).",
        ],
      },
      {
        id: "securite",
        title: "6. Sécurité",
        body: [
          `La session est un cookie protégé (HttpOnly, ${RETENTION.sessionDays} jours), les échanges passent par HTTPS, les formulaires sont protégés contre les envois automatisés, et l’accès à l’administration est réservé à des comptes autorisés.`,
        ],
      },
      {
        id: "mineurs",
        title: "7. Mineurs",
        body: [
          "La création d’un compte est réservée aux personnes d’au moins 15 ans, ou avec l’autorisation d’un titulaire de l’autorité parentale.",
        ],
      },
      {
        id: "cookies",
        title: "8. Cookies",
        body: ["Le détail des cookies et stockages locaux est décrit dans la page Cookies."],
      },
      {
        id: "modifs",
        title: "9. Modifications",
        body: [
          "Cette politique évolue avec le site (nouveau service, nouvel outil). La date de mise à jour est indiquée en haut de page ; en cas de changement important, les titulaires de compte sont prévenus.",
        ],
      },
    ],
  },

  cookies: {
    title: "Cookies et stockage local",
    intro: "Le Cercle n’utilise aucun cookie publicitaire ni de mesure d’audience. Voici tout ce que le site place sur ton appareil.",
    sections: [
      {
        id: "essentiels",
        title: "Ce qui est nécessaire au fonctionnement",
        body: [
          "Ces éléments sont indispensables à un service que tu demandes (te connecter, retrouver ta langue) : ils ne demandent pas de consentement.",
          [
            `lc_session (cookie, ${RETENTION.sessionDays} jours) : garde ta session ouverte après connexion avec Discord. Illisible par les scripts (HttpOnly), posé seulement si tu te connectes.`,
            "lc_oauth_state (cookie, quelques minutes) : sécurise le retour depuis Discord pendant la connexion, puis est supprimé.",
            "le-cercle:locale et le-cercle:theme (stockage local du navigateur) : retiennent ta langue et ton mode jour/nuit. Ils ne quittent pas ton appareil.",
            "le-cercle-announcement (stockage de session) : retient que tu as fermé le bandeau d’annonce, jusqu’à la fermeture de l’onglet.",
          ],
        ],
      },
      {
        id: "non-utilises",
        title: "Ce que nous n’utilisons pas",
        body: [
          "Pas de Google Analytics ni d’outil équivalent, pas de pixel publicitaire (Meta, TikTok…), pas de publicité ciblée, pas de profilage. Si un tel outil était ajouté un jour, nous te demanderions d’abord ton accord, avec un bandeau permettant de refuser aussi facilement que d’accepter, et cette page serait mise à jour.",
        ],
      },
      {
        id: "tiers",
        title: "Contenus de tiers",
        body: [
          "Certaines ressources sont chargées depuis d’autres serveurs, qui voient donc ton adresse IP :",
          [
            "Polices de caractères (Google Fonts).",
            "Images de champions et d’icônes de profil (Riot Games), photos de profil Discord.",
            "Vidéos : la miniature s’affiche sans lecteur ; YouTube (en mode « sans cookie »), Vimeo ou Twitch ne sont chargés qu’après ton clic sur « Lire la vidéo », et peuvent alors poser leurs propres cookies.",
            "Liens vers les réseaux sociaux : aucun contenu n’est chargé tant que tu ne cliques pas.",
          ],
        ],
      },
      {
        id: "gerer",
        title: "Les gérer",
        body: [
          "Tu peux supprimer cookies et stockage local depuis les réglages de ton navigateur, ou te déconnecter du site : le cookie de session est alors effacé. Ta langue et ton thème seront simplement réinitialisés.",
        ],
      },
    ],
  },
};

/* ------------------------------------------------------------------ EN */

const en: Record<LegalKind, LegalDocument> = {
  notice: {
    title: "Legal notice",
    intro: "Legal information about the Le Cercle website and its publisher, as required by French law (LCEN, 21 June 2004).",
    sections: [
      {
        id: "editeur",
        title: "Publisher",
        body: [
          [
            `Site name: ${E.siteName}`,
            `Legal form: ${E.legalForm}`,
            `Legal name: ${E.legalName}`,
            `Registered office: ${E.address}`,
            `Registration: ${E.registration}`,
            ...(E.vatNumber ? [`VAT number: ${E.vatNumber}`] : []),
            `Contact: ${E.contactEmail}`,
          ],
          `Publication director: ${E.publicationDirector}.`,
        ],
      },
      { id: "conception", title: "Design and development", body: [`Site designed and developed by ${E.developer}.`] },
      { id: "hebergeur", title: "Hosting", body: [`The site is hosted by: ${hostLine()}.`] },
      {
        id: "propriete",
        title: "Intellectual property",
        body: [
          "The name “Le Cercle”, its logo, illustrations, texts and layout belong to their publisher or authors unless stated otherwise. Any reproduction or reuse without prior written permission is prohibited.",
          "Logos, names and visuals of partners, teams and creators belong to their respective owners and are shown only to present them.",
        ],
      },
      {
        id: "riot",
        title: "Riot Games",
        body: [
          "Le Cercle uses the public Riot Games API to display rankings and game statistics. League of Legends and Riot Games are trademarks of Riot Games, Inc.",
          RIOT_LEGAL_DISCLAIMER,
        ],
      },
      {
        id: "responsabilite",
        title: "Liability",
        body: [
          "The publisher strives to provide accurate and up-to-date information but cannot guarantee the absence of errors or permanent availability. Rankings and statistics come from the Riot Games API and may be late, incomplete or unavailable.",
          "Links to third-party sites (social networks, streaming platforms, partners) are provided for information; the publisher is not responsible for their content.",
        ],
      },
      {
        id: "donnees",
        title: "Personal data",
        body: ["Personal data processing is described in the privacy policy, and the use of cookies and local storage on the Cookies page."],
      },
      {
        id: "droit",
        title: "Governing law",
        body: ["This site is governed by French law. Failing an amicable settlement, French courts have jurisdiction."],
      },
    ],
  },

  terms: {
    title: "Terms of use",
    intro: "These terms govern the use of the Le Cercle website. By creating an account or using the site’s services, you accept them.",
    sections: [
      {
        id: "objet",
        title: "1. Purpose",
        body: [
          "The site presents the esports organisation Le Cercle: news, events, teams, SoloQ ladder, creators, partners and recruitment. It is published by the person named in the legal notice.",
        ],
      },
      {
        id: "acces",
        title: "2. Access",
        body: [
          "Browsing the site is free and open; no account is needed to read content or to send an application. The publisher may suspend or change all or part of the site at any time, notably for maintenance.",
          "Access costs (connection, equipment) are yours.",
        ],
      },
      {
        id: "compte",
        title: "3. Account",
        body: [
          "Accounts are created with Discord only: we have neither your email nor a password. You must be at least 15, or have permission from a parent or legal guardian.",
          "You are responsible for your Discord account. Information from your Discord profile (username, picture, banner) is refreshed at each login.",
          "You can ask for your account to be deleted at any time (see the privacy policy).",
        ],
      },
      {
        id: "conduite",
        title: "4. Rules of conduct",
        body: [
          "You agree not to:",
          [
            "send false, abusive or discriminatory applications or information, or impersonate someone;",
            "try to access non-public areas of the site, disrupt it or bypass its technical limits (automated submissions, abuse of the ladder refresh button, etc.);",
            "bulk-extract the site’s data or reuse it commercially without permission.",
          ],
          "If you breach these rules, the publisher may refuse an application, suspend or delete an account.",
        ],
      },
      {
        id: "classement",
        title: "5. Ladder and Riot accounts",
        body: [
          "The ladder shows the League of Legends accounts of the organisation and of community members listed there. Data (rank, points, wins and losses, recent games) comes from the Riot Games API; it is indicative and may be late.",
          "If your account is listed, you can ask for it to be hidden or removed at any time.",
        ],
      },
      {
        id: "candidatures",
        title: "6. Applications",
        body: [
          "Sending an application commits neither the applicant nor Le Cercle and guarantees no answer. Submitted information is shared with the recruitment team (see the privacy policy). An applicant accepted as a creator may have their channel featured on the Creators page, with their agreement.",
        ],
      },
      {
        id: "pi",
        title: "7. Intellectual property",
        body: [
          "Site content is protected (see the legal notice). Riot Games trademarks belong to Riot Games, Inc. This site is neither endorsed nor sponsored by Riot Games.",
          "Content you send us (an application’s motivation text, for example) remains yours; you only allow us to use it to review your request.",
        ],
      },
      {
        id: "responsabilite",
        title: "8. Liability",
        body: [
          "The site is provided “as is”. The publisher cannot be held liable for interruptions, Riot Games data errors or indirect damage from using the site, within the limits of the law. Nothing here limits the rights the law gives consumers.",
        ],
      },
      {
        id: "services-futurs",
        title: "9. Upcoming services",
        body: [
          "Coaching and the shop are not open. Before launch, specific terms (terms of sale, right of withdrawal, consumer mediation…) will be published and must be accepted for any order.",
        ],
      },
      {
        id: "evolution",
        title: "10. Changes to these terms",
        body: [
          "These terms may change. The last update date is shown at the top of the page; for significant changes, account holders will be informed.",
        ],
      },
      {
        id: "droit",
        title: "11. Governing law and contact",
        body: [`These terms are governed by French law. Questions: ${E.contactEmail}.`],
      },
    ],
  },

  privacy: {
    title: "Privacy policy",
    intro: "What Le Cercle collects when you use the site, why, for how long, and how to exercise your rights (GDPR).",
    sections: [
      {
        id: "responsable",
        title: "1. Data controller",
        body: [`${E.legalName} (${E.legalForm}), ${E.address}. Contact for any question about your data: ${E.privacyEmail}.`],
      },
      {
        id: "donnees",
        title: "2. Data collected, purposes and retention",
        body: [
          "Visiting the site:",
          [
            "No account, no audience-measurement tool, no advertising, no tracking cookie.",
            "Like any web server, the host records technical logs (IP address, date, requested page) for security and proper operation, kept for 12 months at most.",
          ],
          "Creating an account (Discord) — basis: your consent, given when you create the account:",
          [
            "Your Discord ID, username, and the addresses of your profile picture and banner: to log you in and identify you on the site. Refreshed at each login.",
            "Your preferred language and theme (light/dark), and the date and version of the terms accepted.",
            "We receive neither your email nor your password, and have no access to your Discord servers or messages (“identify” permission only).",
            "Retention: until the account is deleted.",
          ],
          "Sending an application (no account) — basis: your consent, given by ticking the form’s box:",
          [
            "Role sought, nickname or Riot ID, contact (Discord username or email), link (OP.GG, channel…), motivation text.",
            `Purpose: review your application and reply. Retention: ${RETENTION.applicationMonths} months, then automatic deletion if it doesn’t go anywhere; if you are accepted, your data joins the file for your role.`,
            "It is shared with the recruitment team through a private Discord channel and by email.",
          ],
          "Ladder and player profiles — basis: your consent for a community account added at your request, the organisation’s legitimate interest for its players:",
          [
            "Riot ID, region, Riot account identifier, rank, points, wins/losses, champions played, match history of our accounts only, and current game.",
            "Other participants in a game (opponents, non-Le Cercle teammates) are never identified or stored: only their champion and team are used to display a live game.",
            "For players and staff: nickname, role, photo, country, bio, socials, career, entered with the person’s agreement.",
            "Retention: while the account or profile is active; removal on request.",
          ],
          "Creators:",
          [
            "Nickname, avatar, Twitch channel, other socials, bio: displayed publicly with the creator’s agreement. The “live” status is received from Twitch (EventSub), without any viewer identifier.",
          ],
        ],
      },
      {
        id: "destinataires",
        title: "3. Recipients and processors",
        body: [
          "Your data is not sold, rented or given to third parties for commercial purposes. It is accessible only to the people who run the site and recruit for Le Cercle, and to these technical providers:",
          [
            `Host: ${E.host.name}.`,
            "Discord Inc.: login (OAuth) and private notification of the recruitment team.",
            "Riot Games, Inc.: source of ladder data; champion and icon images loaded from their servers.",
            "Twitch Interactive, Inc.: creators’ “live” status.",
            "Email provider (SMTP): application notifications to the team.",
            "Google Fonts: the site’s fonts (Google sees your IP address when the page loads).",
            "YouTube, Vimeo, Twitch: video players, loaded only if you click “Play video”.",
          ],
        ],
      },
      {
        id: "transferts",
        title: "4. Transfers outside the European Union",
        body: [
          "Some providers listed (Discord, Riot Games, Twitch, Google, YouTube) are based in the United States. These transfers rely on GDPR safeguards: an adequacy decision (Data Privacy Framework) or standard contractual clauses.",
        ],
      },
      {
        id: "droits",
        title: "5. Your rights",
        body: [
          "You can at any time ask for access to your data, rectification, erasure, portability, restriction or objection to processing, and withdraw your consent (without affecting what was done before).",
          `Write to ${E.privacyEmail} with your Discord username or contact; we reply within one month. To delete your account, an email request is enough: we erase your account and associated data.`,
          "You may also lodge a complaint with the CNIL (cnil.fr).",
        ],
      },
      {
        id: "securite",
        title: "6. Security",
        body: [
          `The session is a protected cookie (HttpOnly, ${RETENTION.sessionDays} days), traffic goes over HTTPS, forms are protected against automated submissions, and administration is restricted to authorised accounts.`,
        ],
      },
      {
        id: "mineurs",
        title: "7. Minors",
        body: ["Creating an account is reserved for people aged 15 or over, or with the permission of a holder of parental authority."],
      },
      { id: "cookies", title: "8. Cookies", body: ["Cookies and local storage are detailed on the Cookies page."] },
      {
        id: "modifs",
        title: "9. Changes",
        body: [
          "This policy evolves with the site (new service, new tool). The update date is shown at the top of the page; for significant changes, account holders are informed.",
        ],
      },
    ],
  },

  cookies: {
    title: "Cookies and local storage",
    intro: "Le Cercle uses no advertising cookie and no audience measurement. Here is everything the site puts on your device.",
    sections: [
      {
        id: "essentiels",
        title: "What is necessary for the site to work",
        body: [
          "These items are essential to a service you ask for (logging in, keeping your language): they need no consent.",
          [
            `lc_session (cookie, ${RETENTION.sessionDays} days): keeps your session open after logging in with Discord. Unreadable by scripts (HttpOnly), set only if you log in.`,
            "lc_oauth_state (cookie, a few minutes): secures the return from Discord during login, then is deleted.",
            "le-cercle:locale and le-cercle:theme (browser local storage): remember your language and light/dark mode. They never leave your device.",
            "le-cercle-announcement (session storage): remembers you closed the announcement banner, until you close the tab.",
          ],
        ],
      },
      {
        id: "non-utilises",
        title: "What we don’t use",
        body: [
          "No Google Analytics or similar tool, no advertising pixel (Meta, TikTok…), no targeted ads, no profiling. If such a tool were ever added, we would ask for your agreement first, with a banner letting you refuse as easily as accept, and this page would be updated.",
        ],
      },
      {
        id: "tiers",
        title: "Third-party content",
        body: [
          "Some resources are loaded from other servers, which therefore see your IP address:",
          [
            "Fonts (Google Fonts).",
            "Champion and profile icon images (Riot Games), Discord profile pictures.",
            "Videos: the thumbnail shows without a player; YouTube (in “no-cookie” mode), Vimeo or Twitch load only after you click “Play video”, and may then set their own cookies.",
            "Social links: nothing is loaded until you click.",
          ],
        ],
      },
      {
        id: "gerer",
        title: "Managing them",
        body: [
          "You can delete cookies and local storage from your browser settings, or log out of the site: the session cookie is then erased. Your language and theme will simply be reset.",
        ],
      },
    ],
  },
};

export const legalDocuments: Record<Locale, Record<LegalKind, LegalDocument>> = { fr, en };

/** Vrai tant qu'un champ d'identité reste à renseigner (avertit le développeur, jamais le visiteur). */
export const legalIsIncomplete = JSON.stringify(E).includes(TODO);
