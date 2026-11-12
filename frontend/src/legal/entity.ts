/*
  Identité de l'éditeur du site - point ISOLÉ : c'est ICI (et nulle part ailleurs)
  qu'on renseigne les informations légales, lues par les pages Mentions légales,
  CGU, Confidentialité et Cookies, ainsi que par le pied de page (adresse de contact).
  Toute valeur « À COMPLÉTER » (`TODO`) doit être remplacée avant l'ouverture au public
  (cf. docs/legal.md). Complété le 2026-10-10 d'après la réponse du client du 2026-10-01,
  sauf le téléphone de l'éditeur (cf. plus bas).

  Décision développeur du 2026-10-02, à valider avec le client (ajout au DAT) : ces
  informations n'étant pas dans le DAT, elles sont laissées en marqueurs explicites
  plutôt qu'inventées - à obtenir auprès du client (Aton).
*/
import { CONTACT_EMAIL } from "../data/socials";

export const TODO = "À COMPLÉTER";

export const LEGAL_ENTITY = {
  /** Nom commercial du site. */
  siteName: "Le Cercle",
  /** Adresse publique du site (cf. `deploy/Caddyfile`). */
  siteUrl: "https://www.le-cercle-esport.fr",
  /** Forme juridique. */
  legalForm: "Entreprise individuelle (EI)",
  /** Dénomination exacte : l'éditeur est une personne physique qui exerce sous le nom « Le Cercle ». */
  legalName: "Antoine Debreil, entrepreneur individuel, exerçant sous le nom commercial « Le Cercle »",
  /**
   * Adresse de l'éditeur (siège déclaré par le client le 2026-10-01), publiée le 2026-10-10 sur
   * décision du développeur : la LCEN (art. 1-1) l'impose à un éditeur professionnel. Les pages
   * sautent la ligne si la valeur est remise à null.
   */
  address: "195 rue de Solférino, Appt 5, 59800 Lille, France" as string | null,
  /**
   * Numéro de téléphone de l'éditeur (exigé pour une personne physique par la LCEN, art. 1-1) :
   * NON COMMUNIQUÉ par le client à ce jour (ne pas confondre avec celui d'OVH, `host.phone`).
   */
  phone: null as string | null,
  /** SIREN / SIRET (EI immatriculée) - déclarés par le client le 2026-10-01. */
  registration: "SIREN 106 566 797 - SIRET 106 566 797 00010",
  /** Numéro de TVA intracommunautaire, si assujetti. */
  vatNumber: null as string | null,
  /** Directeur de la publication (personne physique). */
  publicationDirector: "Antoine Debreil (« Aton »), fondateur",
  /** Adresse de contact publique, affichée dans le pied de page et le formulaire partenaires. */
  contactEmail: CONTACT_EMAIL,
  /** Adresse dédiée aux demandes RGPD ; à défaut, la même que le contact. */
  privacyEmail: CONTACT_EMAIL,
  /** Référent RGPD : désigné par le client le 2026-10-01 (pas de DPO obligatoire pour cette structure). */
  privacyContact: "Antoine Debreil (« Aton »)",
  /** Réalisation du site. */
  developer: "Erwann Lesech (« R-One »)",
  /** Hébergeur : obligatoire (LCEN). VPS OVH (décision du 2026-09-28, cf. docs/deploiement-vps.md). */
  host: {
    name: "OVH SAS",
    address: "2 rue Kellermann, 59100 Roubaix, France",
    phone: "09 72 10 10 07" as string | null,
    website: "https://www.ovhcloud.com" as string | null,
  },
} as const;

/**
 * Version des documents. Doit rester alignée sur `TERMS_VERSION` côté backend
 * (`app/core/config.py`, enregistré dans `users.terms_version` à l'inscription) :
 * à changer à chaque évolution significative des CGU ou de la politique de
 * confidentialité.
 */
export const LEGAL_VERSION = "2026-11-12";
export const LEGAL_UPDATED = { fr: "12 novembre 2026", en: "12 November 2026" } as const;

/** Durées de conservation, alignées sur le code (cf. docs/legal.md). */
export const RETENTION = {
  /** `APPLICATION_RETENTION_DAYS` (backend) - candidatures non abouties. */
  applicationMonths: 12,
  /** `SESSION_MAX_AGE_SECONDS` (backend) - 14 jours. */
  sessionDays: 14,
  /** `AUDIT_RETENTION_DAYS` (backend) - journal des modifications d'administration. */
  auditMonths: 12,
  /** `BACKUP_KEEP_DAYS` (deploy/backup-postgres.sh) - sauvegardes de la base. */
  backupDays: 14,
  /** Durée du cookie `lc_pending_signup` (backend, `auth.py`). */
  pendingSignupMinutes: 10,
} as const;
