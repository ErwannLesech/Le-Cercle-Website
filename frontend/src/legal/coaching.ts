import type { Locale } from "@/i18n/translations";
import { COACHING_ENABLED } from "@/lib/features";
import type { LegalBlock, LegalDocument, LegalKind } from "./documents";

/*
  Textes légaux du coaching (Lot 2, docs/coaching.md), ajoutés aux CGU et à la politique de confidentialité
  SEULEMENT quand le coaching est ouvert (VITE_COACHING_ENABLED) : tant qu'il ne l'est pas, les textes
  actuels disent qu'il n'est pas ouvert. PROJET À FAIRE VALIDER par un juriste avant l'ouverture, et à
  l'ouverture : passer `LEGAL_VERSION` (legal/entity.ts) et `terms_version` (backend/app/core/config.py)
  à la même nouvelle date, puis ajouter les conditions de vente quand le paiement s'ouvrira (phase 2).

  Chaque affirmation sur les données renvoie à du code : date de naissance (`users.birth_date`), représentant
  légal (`guardian_authorizations`), séances (`bookings`, `booking_participants`, `session_notes`), messages privés
  Discord (app/services/coaching_notifications.py), tâche de purge (coaching_bookings.housekeeping).
*/

type Docs = Record<LegalKind, LegalDocument>;

const termsFr: LegalBlock[] = [
  "Le coaching met en relation des joueurs ayant un compte sur le site et des coachs indépendants, pour des séances à distance. Les coachs sont des professionnels indépendants : ils fixent leurs horaires et leurs méthodes, et ne sont pas salariés du Cercle. Le Cercle fournit la plateforme de mise en relation (profils, planning, réservation) ; il n’est pas partie à la séance elle-même et ne garantit aucun résultat ni aucun rang.",
  [
    "Tant que le paiement n’est pas ouvert, les séances sont gratuites. Avant l’ouverture des paiements, des conditions générales de vente (prix, commission, droit de rétractation, médiation de la consommation) seront publiées et devront être acceptées.",
    "Le coach ne joue jamais sur ton compte de jeu : le partage de compte est interdit par Riot Games et par Le Cercle, et tout service de « boost » est exclu. Un coach qui l’enfreint est suspendu.",
    "Le coaching est ouvert à partir de 13 ans. Avant 18 ans, l’accord d’un représentant légal est demandé par email avant la première séance ; il vaut 12 mois pour les séances de coaching du compte.",
    "Tu peux annuler une séance à venir depuis la page « Mes séances ». Le coach peut annuler ou refuser une demande ; tu es prévenu par message privé Discord.",
    "Les coachs sont classés par ordre alphabétique, sans mise en avant payante. Un badge indique les coachs liés au Cercle. Les références d’un coach sont déclarées par lui ; celles marquées « vérifiées » ont été contrôlées par Le Cercle.",
  ],
  "Les marques de Riot Games appartiennent à Riot Games, Inc. La boutique n’est pas ouverte : ses conditions spécifiques seront publiées avant son lancement.",
];

const termsEn: LegalBlock[] = [
  "Coaching connects players who have an account on the site with independent coaches, for remote sessions. Coaches are independent professionals: they set their own hours and methods, and are not employed by Le Cercle. Le Cercle provides the matching platform (profiles, schedule, booking); it is not a party to the session itself and guarantees no result or rank.",
  [
    "While payment is not open, sessions are free. Before payments open, terms of sale (prices, commission, right of withdrawal, consumer mediation) will be published and must be accepted.",
    "The coach never plays on your game account: account sharing is forbidden by Riot Games and by Le Cercle, and any “boosting” service is excluded. A coach who breaks this is suspended.",
    "Coaching is open from age 13. Under 18, a legal guardian’s consent is requested by email before the first session; it is valid for 12 months for the account’s coaching sessions.",
    "You can cancel an upcoming session from the “My sessions” page. The coach can cancel or decline a request; you are told by Discord private message.",
    "Coaches are listed alphabetically, with no paid placement. A badge marks coaches tied to Le Cercle. A coach’s references are declared by the coach; those marked “verified” were checked by Le Cercle.",
  ],
  "Riot Games trademarks belong to Riot Games, Inc. The shop is not open: its specific terms will be published before launch.",
];

const privacyFr: LegalBlock[] = [
  "Réserver une séance de coaching - base : ton consentement (tu réserves toi-même) ; pour un mineur, l’accord de son représentant légal :",
  [
    "Ta date de naissance, demandée à ta première réservation seulement : elle sert à vérifier l’âge minimum (13 ans) et à savoir si l’accord d’un représentant légal est nécessaire (moins de 18 ans). Elle n’est jamais affichée. Durée : jusqu’à la suppression du compte.",
    "Pour un élève de moins de 18 ans : le nom et l’email du représentant légal, uniquement pour lui envoyer la demande d’accord. Une demande restée sans réponse est supprimée 30 jours après son expiration ; la preuve de l’accord (date et version des conditions) est gardée 12 mois.",
    "Tes réservations (coach, séance, date, statut) et, si tu en écris un, ton message au coach. Le coach voit ton pseudo, ton avatar Discord et ton message ; il ne reçoit ni ta date de naissance ni l’email de ton représentant légal. Durée : tant que ton compte existe.",
    "Le compte rendu écrit par le coach après une séance : tu ne le vois que si le coach choisit de te le partager. Durée : tant que ton compte existe.",
    "Rappels et suivi de tes séances : envoyés en message privé Discord par le bot du Cercle (nous n’avons pas ton email). Si tu n’acceptes pas les messages privés du serveur, tu ne les reçois pas.",
  ],
  "Être coach - base : ton accord et l’exécution de ta mission :",
  [
    "Profil public (nom affiché, photo, présentation, références, offres, langues, postes), statut d’indépendant (nom d’exercice affiché ; le numéro SIRET n’est jamais affiché), lien de visio, plages de disponibilité. Durée : tant que tu es coach ; retrait à ta demande.",
  ],
];

const privacyEn: LegalBlock[] = [
  "Booking a coaching session - basis: your consent (you book yourself); for a minor, the legal guardian’s consent:",
  [
    "Your date of birth, asked on your first booking only: it checks the minimum age (13) and whether a legal guardian’s consent is needed (under 18). It is never displayed. Retention: until your account is deleted.",
    "For a student under 18: the legal guardian’s name and email, only to send the consent request. A request left unanswered is deleted 30 days after it expires; the proof of consent (date and terms version) is kept for 12 months.",
    "Your bookings (coach, session, date, status) and, if you write one, your message to the coach. The coach sees your username, Discord avatar and message; they do not receive your date of birth or your guardian’s email. Retention: as long as your account exists.",
    "The write-up the coach adds after a session: you only see it if the coach chooses to share it. Retention: as long as your account exists.",
    "Reminders and follow-up for your sessions: sent as a Discord private message by Le Cercle’s bot (we don’t have your email). If you don’t accept the server’s private messages, you won’t get them.",
  ],
  "Being a coach - basis: your agreement and performance of your assignment:",
  [
    "Public profile (display name, photo, bio, references, offers, languages, roles), freelancer status (trading name shown; the SIRET number is never shown), video link, availability slots. Retention: while you are a coach; removal on request.",
  ],
];

/** Ajoute le coaching aux documents légaux, quand il est ouvert. Modifie les documents reçus. */
export function applyCoachingLegal(documents: Record<Locale, Docs>): void {
  if (!COACHING_ENABLED) return;
  const terms: Record<Locale, { title: string; body: LegalBlock[] }> = {
    fr: { title: "11. Coaching et services à venir", body: termsFr },
    en: { title: "11. Coaching and upcoming services", body: termsEn },
  };
  const privacy: Record<Locale, LegalBlock[]> = { fr: privacyFr, en: privacyEn };
  const recipient: Record<Locale, string> = {
    fr: "Coachs : pseudo, avatar Discord et message de la personne qui réserve une séance avec eux, pendant la séance seulement.",
    en: "Coaches: username, Discord avatar and message of the person booking a session with them, for that session only.",
  };
  for (const locale of ["fr", "en"] as const) {
    const sections = documents[locale].terms.sections;
    const index = sections.findIndex((section) => section.id === "services-futurs");
    if (index >= 0) sections[index] = { ...sections[index], ...terms[locale] };
    const data = documents[locale].privacy.sections.find((section) => section.id === "donnees");
    data?.body.push(...privacy[locale]);
    const recipients = documents[locale].privacy.sections.find((section) => section.id === "destinataires");
    const list = recipients?.body.find(Array.isArray);
    if (Array.isArray(list)) list.push(recipient[locale]);
  }
}
