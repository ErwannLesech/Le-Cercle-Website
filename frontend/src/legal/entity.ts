/*
  Identité de l'éditeur du site — point ISOLÉ : c'est ICI (et nulle part ailleurs)
  qu'on renseigne les informations légales, lues par les pages Mentions légales,
  CGU, Confidentialité et Cookies. Toute valeur « À COMPLÉTER » doit être remplacée
  avant l'ouverture au public (cf. docs/legal.md).

  Décision développeur du 2026-09-25 : ces informations n'étant pas dans le DAT,
  elles sont laissées en marqueurs explicites plutôt qu'inventées — à obtenir
  auprès du client (Aton).
*/
export const TODO = "À COMPLÉTER";

export const LEGAL_ENTITY = {
  /** Nom commercial du site. */
  siteName: "Le Cercle",
  /** Forme juridique : association loi 1901, SAS, SASU, micro-entreprise… */
  legalForm: TODO,
  /** Dénomination sociale exacte. */
  legalName: TODO,
  /** Adresse du siège (obligatoire pour une société ; pour un particulier, voir LCEN art. 6-III-2). */
  address: TODO,
  /** SIREN / SIRET, ou n° RNA pour une association. */
  registration: TODO,
  /** Numéro de TVA intracommunautaire, si assujetti. */
  vatNumber: null as string | null,
  /** Directeur de la publication (personne physique). */
  publicationDirector: "Antoine (« Aton »), fondateur — nom complet " + TODO,
  /** Adresse de contact publique (déjà affichée dans le pied de page). */
  contactEmail: "contact@lecercle.example",
  /** Adresse dédiée aux demandes RGPD ; à défaut, la même que le contact. */
  privacyEmail: "contact@lecercle.example",
  /** Réalisation du site. */
  developer: "Erwann Lesech (« R-One »)",
  /** Hébergeur : obligatoire (LCEN). Fournisseur du VPS non encore choisi. */
  host: {
    name: TODO,
    address: TODO,
    phone: null as string | null,
    website: null as string | null,
  },
} as const;

/**
 * Version des documents. Doit rester alignée sur `TERMS_VERSION` côté backend
 * (`app/core/config.py`, enregistré dans `users.terms_version` à l'inscription) :
 * à changer à chaque évolution significative des CGU ou de la politique de
 * confidentialité.
 */
export const LEGAL_VERSION = "2026-09-25";
export const LEGAL_UPDATED = { fr: "25 septembre 2026", en: "25 September 2026" } as const;

/** Durées de conservation, alignées sur le code (cf. docs/legal.md). */
export const RETENTION = {
  /** `APPLICATION_RETENTION_DAYS` (backend) — candidatures non abouties. */
  applicationMonths: 12,
  /** `SESSION_MAX_AGE_SECONDS` (backend) — 14 jours. */
  sessionDays: 14,
} as const;
