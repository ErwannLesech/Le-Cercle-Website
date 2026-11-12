import { LEGAL_ENTITY as E, TODO } from "./entity";
import type { LegalDocument, LegalSection } from "./documents";

/*
  Textes du coaching payant (Lot 2) : CGV du coaching, charte du coach, et sections ajoutées à la
  politique de confidentialité. PREMIERS JETS À VALIDER PAR UN JURISTE (cahier des charges,
  section 15) : en particulier le droit de rétractation (L2), le médiateur de la consommation (L1),
  les obligations d'information de la plateforme (L3) et le parcours des mineurs (L7). Les
  valeurs chiffrées reprennent les réglages par défaut du site (commission 10 %, remboursement
  jusqu'à 24 h avant, garde de 30 min, 48 h pour un mineur) : à mettre à jour s'ils changent.
*/

export const COACHING_LEGAL_DRAFT = true;

const draftFr = "Version provisoire, en cours de validation par un juriste.";
const draftEn = "Provisional version, being reviewed by a lawyer.";

const termsFr: LegalDocument = {
  title: "Conditions générales de vente du coaching",
  intro: `Ces conditions encadrent la réservation et le paiement des séances de coaching League of Legends proposées sur ${E.siteName}. ${draftFr}`,
  sections: [
    {
      id: "roles",
      title: "1. Qui vend quoi",
      body: [
        "Chaque coach est un professionnel indépendant, immatriculé (SIRET). C’est lui qui vend la séance et qui l’exécute : le contrat de prestation est conclu entre toi et le coach.",
        `${E.legalName} exploite la plateforme : il met en relation, encaisse le paiement pour le compte du coach via Stripe et prélève une commission. Il n’est pas partie au contrat de coaching.`,
        "Le classement des coachs est alphabétique : aucun coach n’est mis en avant contre rémunération.",
      ],
    },
    {
      id: "prix",
      title: "2. Prix et commission",
      body: [
        "Le prix affiché est le prix total payé par l’élève, en euros, toutes taxes comprises le cas échéant. Aucun frais supplémentaire n’est ajouté.",
        "Le Cercle prélève une commission de 10 % du prix (taux en vigueur à la réservation) et prend en charge tous les frais de paiement Stripe. Le coach reçoit le reste.",
        "Le prix et la commission sont figés au moment de la réservation : une modification ultérieure ne change pas une séance déjà réservée.",
      ],
    },
    {
      id: "reservation",
      title: "3. Réservation et paiement",
      body: [
        "Réserver demande un compte sur le site. Le créneau choisi t’est réservé 30 minutes, le temps du paiement ; sans paiement, il est libéré.",
        "Le paiement se fait par carte (ou Apple Pay, Google Pay) sur une page sécurisée de Stripe. Le Cercle ne voit jamais tes données de carte.",
        "La séance est confirmée dès que le paiement est validé. Tu reçois alors les coordonnées du coach (Discord ou lien de visio), un rappel la veille et une heure avant.",
        "Avant de payer, tu acceptes ces conditions, tu t’engages à ne pas partager ton compte ni demander de boost, et tu déclares avoir un compte League of Legends actif. Ces confirmations sont horodatées avec la version des textes.",
      ],
    },
    {
      id: "mineurs",
      title: "4. Élèves mineurs (13 à 17 ans)",
      body: [
        "Le coaching est réservé aux personnes de 13 ans et plus. La date de naissance est demandée une seule fois ; elle ne sert qu’à vérifier l’âge et n’est jamais montrée au coach.",
        "Pour un élève de 13 à 17 ans, son représentant légal reçoit un e-mail : il lit le récapitulatif, donne son accord par un clic explicite puis paie la séance. Le créneau est gardé 48 heures. L’accord vaut 12 mois pour les réservations suivantes, que le représentant paie toujours.",
        "Lors d’une séance avec un mineur, le coach utilise un canal traçable.",
      ],
    },
    {
      id: "retractation",
      title: "5. Exécution et droit de rétractation",
      body: [
        "En réservant, tu demandes l’exécution de la séance à la date choisie. Le coaching étant une prestation de loisir fournie à une date déterminée, le droit de rétractation de 14 jours ne s’applique pas (article L221-28 12° du Code de la consommation).",
        `${TODO} : qualification et libellés définitifs à confirmer par un juriste (point L2).`,
      ],
    },
    {
      id: "annulation",
      title: "6. Annulation, absence et remboursement",
      body: [
        [
          "Tu annules au moins 24 heures avant la séance : remboursement intégral, automatique.",
          "Tu annules moins de 24 heures avant : aucun remboursement (tu en es averti avant de confirmer, et une case spécifique est demandée si tu réserves moins de 24 heures avant).",
          "Le coach annule : remboursement intégral, automatique.",
          "Le coach ne se présente pas : signale-le depuis « Mes séances » dans les 7 jours ; après vérification par Le Cercle, remboursement intégral.",
          "Tu ne te présentes pas : la séance est due.",
          "Le Cercle peut annuler une séance (motif sérieux, coach suspendu) et rembourser tout ou partie.",
        ],
        "Un remboursement arrive sur le moyen de paiement utilisé, en 5 à 10 jours selon ta banque. Pour décaler une séance, annule-la puis réserve un autre créneau.",
      ],
    },
    {
      id: "obligations",
      title: "7. Tes engagements",
      body: [
        "Le coach ne joue jamais sur ton compte et tu ne lui communiques pas tes identifiants : le partage de compte et le boosting sont interdits par les règles de Riot Games.",
        "Tu restes courtois. Le Cercle peut refuser une réservation ou suspendre un compte en cas d’abus.",
      ],
    },
    {
      id: "responsabilite",
      title: "8. Responsabilité",
      body: [
        "Le coach est seul responsable du contenu et de l’exécution de sa séance. Le Cercle vérifie l’identité professionnelle des coachs (SIRET, inscription Stripe) et leurs références avant de les afficher comme vérifiées, sans garantir un résultat de progression ou de classement.",
      ],
    },
    {
      id: "litiges",
      title: "9. Réclamations et médiation",
      body: [
        `Pour toute réclamation : ${E.contactEmail}. Nous répondons sous 7 jours.`,
        `Médiateur de la consommation : ${TODO} (point L1). En cas de litige non résolu, tu peux saisir gratuitement le médiateur, ou la plateforme européenne de règlement en ligne des litiges.`,
        "Droit applicable : droit français.",
      ],
    },
  ],
};

const termsEn: LegalDocument = {
  title: "Coaching terms of sale",
  intro: `These terms cover booking and paying for League of Legends coaching sessions on ${E.siteName}. ${draftEn}`,
  sections: [
    {
      id: "roles",
      title: "1. Who sells what",
      body: [
        "Each coach is an independent, registered professional. The coach sells and delivers the session: the coaching contract is between you and the coach.",
        `${E.legalName} runs the platform: it connects you, collects the payment on the coach’s behalf through Stripe and takes a commission. It is not a party to the coaching contract.`,
        "Coaches are listed alphabetically: no coach is promoted in exchange for payment.",
      ],
    },
    {
      id: "prix",
      title: "2. Price and commission",
      body: [
        "The displayed price is the total paid by the student, in euros. No extra fee is added.",
        "Le Cercle takes a 10% commission (rate in force when booking) and pays all Stripe payment fees. The coach receives the rest.",
        "Price and commission are locked at booking: later changes never affect an existing booking.",
      ],
    },
    {
      id: "reservation",
      title: "3. Booking and payment",
      body: [
        "Booking requires an account. The slot is held for you for 30 minutes while you pay; without payment, it is released.",
        "Payment is made by card (or Apple Pay, Google Pay) on a secure Stripe page. Le Cercle never sees your card details.",
        "The session is confirmed as soon as payment succeeds. You then get the coach’s contact details, a reminder the day before and one hour before.",
        "Before paying, you accept these terms, commit not to share your account or ask for boosting, and declare an active League of Legends account. These confirmations are timestamped with the version of the texts.",
      ],
    },
    {
      id: "mineurs",
      title: "4. Students under 18 (13 to 17)",
      body: [
        "Coaching is open to people aged 13 and over. Your date of birth is asked once, only to check your age, and is never shown to the coach.",
        "For a student aged 13 to 17, their legal guardian receives an email, gives consent with an explicit click, then pays. The slot is held for 48 hours. Consent is valid for 12 months for later bookings, always paid by the guardian.",
        "During a session with a minor, the coach uses a traceable channel.",
      ],
    },
    {
      id: "retractation",
      title: "5. Performance and right of withdrawal",
      body: [
        "By booking, you request the session on the chosen date. Coaching being a leisure service provided on a set date, the 14-day withdrawal right does not apply (French Consumer Code, art. L221-28 12°).",
        `${TODO}: final wording to be confirmed by a lawyer (item L2).`,
      ],
    },
    {
      id: "annulation",
      title: "6. Cancellation, no-show and refund",
      body: [
        [
          "You cancel at least 24 hours before: full automatic refund.",
          "You cancel less than 24 hours before: no refund (you are warned before confirming).",
          "The coach cancels: full automatic refund.",
          "The coach does not show up: report it from “My sessions” within 7 days; after review, full refund.",
          "You do not show up: the session is due.",
          "Le Cercle may cancel a session (serious reason, suspended coach) and refund all or part of it.",
        ],
        "Refunds reach the original payment method within 5 to 10 days depending on your bank. To move a session, cancel it and book another slot.",
      ],
    },
    {
      id: "obligations",
      title: "7. Your commitments",
      body: ["The coach never plays on your account and you never share your credentials: account sharing and boosting break Riot Games’ rules. Stay respectful; Le Cercle may refuse a booking or suspend an account in case of abuse."],
    },
    {
      id: "responsabilite",
      title: "8. Liability",
      body: ["The coach alone is responsible for the content and delivery of the session. Le Cercle checks coaches’ professional identity and references before showing them as verified, without guaranteeing any progress or rank."],
    },
    {
      id: "litiges",
      title: "9. Complaints and mediation",
      body: [`Complaints: ${E.contactEmail}. We reply within 7 days.`, `Consumer mediator: ${TODO} (item L1).`, "Governing law: French law."],
    },
  ],
};

const charterFr: LegalDocument = {
  title: "Charte du coach",
  intro: `Les engagements de chaque coach qui vend ses séances sur ${E.siteName}. ${draftFr}`,
  sections: [
    {
      id: "statut",
      title: "1. Statut",
      body: [
        "Tu exerces comme professionnel indépendant, avec un SIRET valide. Tu es le vendeur de tes séances et tu en assumes les obligations (facturation, déclarations sociales et fiscales, TVA le cas échéant).",
        "Tu adhères à un médiateur de la consommation et tu en communiques les coordonnées à tes élèves (point L1, à confirmer).",
        "Le Cercle déclare chaque année les revenus perçus par l’intermédiaire de la plateforme (DAC7).",
      ],
    },
    {
      id: "paiements",
      title: "2. Paiements",
      body: [
        "Les élèves te paient directement sur ton compte Stripe Express. Le Cercle prélève une commission de 10 % et paie tous les frais Stripe : tu reçois toujours exactement le reste. Versements hebdomadaires, le lundi.",
        "Un remboursement intégral (ton annulation, ton absence, annulation dans le délai par l’élève) te ramène à zéro sur la séance : la commission t’est rendue au prorata. Si ton solde ne suffit pas, Stripe le récupère sur tes encaissements suivants.",
      ],
    },
    {
      id: "qualite",
      title: "3. Profil et qualité",
      body: [
        "Ton profil est exact : parcours, références et résultats vérifiables. L’équipe du Cercle vérifie tes références avant de les afficher.",
        "Tu ne cites un joueur accompagné qu’avec son accord.",
        "Tu tiens ton agenda à jour et tu honores les séances réservées. Une annulation de ta part rembourse l’élève en totalité ; les annulations répétées sont suivies et peuvent mener à une suspension.",
        "Tu clôtures chaque séance et tu laisses un compte rendu utile à l’élève.",
      ],
    },
    {
      id: "conduite",
      title: "4. Conduite",
      body: [
        "Tu ne joues jamais sur le compte d’un élève, ne demandes jamais ses identifiants et ne proposes aucun boost.",
        "Avec un élève mineur, tu utilises un canal traçable (salon Discord, visio enregistrable), jamais un échange privé non traçable, et tu restes strictement dans le cadre de la séance.",
        "Tu ne détournes pas les élèves de la plateforme pour des séances payées hors du site.",
        "Tu respectes la confidentialité des informations de tes élèves (pseudo, note de réservation) et ne les utilises que pour la séance.",
      ],
    },
    {
      id: "sanctions",
      title: "5. Suspension",
      body: ["En cas de manquement, Le Cercle peut suspendre ton profil. Les séances confirmées sont alors annulées et remboursées si nécessaire."],
    },
  ],
};

const charterEn: LegalDocument = {
  title: "Coach charter",
  intro: `The commitments of every coach selling sessions on ${E.siteName}. ${draftEn}`,
  sections: [
    { id: "statut", title: "1. Status", body: ["You work as a registered independent professional. You are the seller of your sessions and handle invoicing, tax and social declarations. You join a consumer mediator (to be confirmed). Le Cercle reports income earned through the platform every year (DAC7)."] },
    { id: "paiements", title: "2. Payments", body: ["Students pay you directly on your Stripe Express account. Le Cercle takes a 10% commission and pays all Stripe fees: you always receive exactly the rest, paid out weekly on Mondays. A full refund brings you back to zero on the session; the commission is returned to you pro rata."] },
    { id: "qualite", title: "3. Profile and quality", body: ["Your profile is accurate and your references verifiable. You only name a player you coached with their consent. You keep your calendar up to date and honour booked sessions; repeated cancellations may lead to suspension. You close each session and leave a useful report."] },
    { id: "conduite", title: "4. Conduct", body: ["You never play on a student’s account or ask for credentials, and offer no boosting. With a minor, you use a traceable channel. You do not take students off the platform for sessions paid elsewhere, and you keep their information confidential."] },
    { id: "sanctions", title: "5. Suspension", body: ["If you breach this charter, Le Cercle may suspend your profile; confirmed sessions are then cancelled and refunded if needed."] },
  ],
};

/** Sections ajoutées à la politique de confidentialité (après « Données collectées »). */
export const coachingPrivacySections: Record<"fr" | "en", LegalSection[]> = {
  fr: [
    {
      id: "coaching",
      title: "Coaching payant",
      body: [
        "Réserver une séance - base : l’exécution du contrat de coaching et nos obligations légales (comptabilité, fiscalité) :",
        [
          "La séance : coach, offre, date, prix, commission, statut, note facultative laissée au coach, pseudos des autres participants (duo, équipe), cases cochées horodatées avec la version des textes, compte rendu du coach. Conservée 10 ans (obligations comptables).",
          "Ta date de naissance : uniquement pour vérifier ton âge (13 ans minimum, accord parental avant 18 ans). Jamais montrée au coach ni affichée. Conservée tant que ton compte existe.",
          "Le paiement est traité par Stripe Payments Europe (sous-traitant, et responsable de traitement pour la lutte contre la fraude) : nous ne recevons ni ton numéro de carte ni ton e-mail de paiement, seulement les identifiants Stripe du paiement, de la charge, de la commission et des remboursements (conservés 10 ans).",
          "Le coach voit ton pseudo, ton avatar, la note de réservation et, pour un mineur, seulement cette information (pas l’âge).",
          "Rappels et confirmations par message privé Discord (bot du Cercle).",
        ],
        "Élève mineur - base : le consentement du représentant légal :",
        [
          "L’e-mail du représentant légal, saisi par l’élève, sert uniquement à lui envoyer la demande d’accord et la confirmation de paiement.",
          "Preuve de l’accord : date, version des textes, empreinte chiffrée de l’adresse IP (jamais l’adresse elle-même). Conservée 12 mois après la fin de validité de l’accord (12 mois).",
          "Une demande non acceptée est supprimée 30 jours après son expiration.",
        ],
        "Coachs - base : le contrat de coach et nos obligations légales (DAC7) : profil public (nom affiché, photo importée ou, à défaut, photo Discord, présentation, public visé, joueurs accompagnés, liens publics), SIRET, coordonnées données aux élèves après paiement, références, identifiant du compte Stripe Express (l’identité et les coordonnées bancaires sont collectées par Stripe, pas par Le Cercle). Événements techniques Stripe conservés 12 mois.",
      ],
    },
  ],
  en: [
    {
      id: "coaching",
      title: "Paid coaching",
      body: [
        "Booking a session - basis: performance of the coaching contract and legal obligations (accounting, tax):",
        [
          "The session (coach, offer, date, price, commission, status, optional note, other players’ names, timestamped confirmations, coach report): kept 10 years.",
          "Your date of birth: only to check your age; never shown to the coach. Kept while your account exists.",
          "Payment is processed by Stripe Payments Europe: we never receive your card number or payment email, only Stripe identifiers (kept 10 years).",
          "Reminders and confirmations by Discord direct message.",
        ],
        "Students under 18 - basis: the legal guardian’s consent: the guardian’s email (only for the consent request and payment confirmation); proof of consent (date, version, hashed IP address) kept 12 months after the consent expires; an unanswered request is deleted 30 days after it expires.",
        "Coaches - basis: the coach contract and legal obligations (DAC7): public profile (display name, uploaded photo or, failing that, Discord picture, bio, target audience, players coached, public links), SIRET, contact details given to students after payment, references, Stripe Express account identifier. Stripe technical events kept 12 months.",
      ],
    },
  ],
};

export const coachingLegal = {
  fr: { coaching_terms: termsFr, coach_charter: charterFr },
  en: { coaching_terms: termsEn, coach_charter: charterEn },
} as const;
