# Coaching (Lot 2)

Réservation de sessions de coaching entre des coachs indépendants et des joueurs
ayant un compte sur le site, avec paiement externalisé (Stripe Connect) et une
commission réglable pour la structure.

**État : phase 1 construite (branche `feature/coaching`).** Pas de drapeau d'activation : le module est visible dès que la branche tourne, et fusionner la PR dans `main` vaut décision de l'ouvrir en production. Ce document
fixe les décisions prises avec Erwann, le périmètre par phases, le modèle de
données, les parcours et les points légaux à traiter avant l'ouverture des
paiements. Il est mis à jour au fil du développement.

## État d'avancement

| Phase | État |
| --- | --- |
| 0. Cadrage | Fait (ce document) |
| 1. Vitrine et réservation sans paiement | Construite : backend testé (`tests/test_api_coaching.py`, `tests/test_coaching_slots.py`), frontend compilé et lint propre, **pas encore vérifié visuellement dans un navigateur** |
| 2. Paiement Stripe Connect | Non commencée (attend la clé de production Riot, la validation légale et le choix de charge Stripe) |
| 3. Confort (avis, groupes, quiz, agenda) | Non commencée |

### Ce que contient la phase 1

- Backend : `app/api/coaching.py` (public, élève, espace coach, administration),
  `app/services/coaching.py` (réglages, profils, offres, disponibilités, créneaux),
  `coaching_bookings.py` (réservations, séries, mineurs, tâche de fond),
  `coaching_slots.py` (calcul pur des créneaux), `coaching_notifications.py` (e-mail au
  représentant légal, messages privés Discord).
- Frontend : `/coaching`, `/coaching/<slug>`, `/coaching/mes-seances`, `/coaching/espace` (espace
  coach), `/coaching/autorisation/<jeton>` (représentant légal), `/admin/coaching`.
- Textes légaux du coaching (`frontend/src/legal/coaching.ts`) : ajoutés aux CGU et à la politique de
  confidentialité. **Projet à faire valider par un juriste avant la fusion.**
- Rien n'est payant : `PAYMENTS_AVAILABLE = False` (`coaching.py`) refuse toute offre à prix non nul.

### Écarts au plan initial

- **Pas de contrainte d'exclusion PostgreSQL** (elle exigerait l'extension `btree_gist`) : la
  réservation prend un verrou sur la ligne du coach (`SELECT ... FOR UPDATE`) puis revérifie le créneau
  dans la même transaction (test de concurrence du créneau pris).
- Statut de réservation `pending_coach` ajouté (le coach valide, si `auto_confirm` est faux).
- Les élèves n'ont pas d'e-mail sur le site : leurs rappels passent par un **message privé Discord** du
  bot du classement (`DISCORD_LADDER_BOT_TOKEN`) ; sans bot configuré, ils sont simplement ignorés.
  L'e-mail ne sert qu'au représentant légal d'un mineur (SMTP et `SITE_URL` requis).
- Pas de `coach_applications` en phase 1 : l'administration crée le profil d'un compte existant
  (par identifiant Discord), le coach le remplit puis le soumet, l'administration le valide.
- L'espace du coach est en français seulement (comme l'administration).
- Les séances de groupe et les avis sont refusés par l'API tant que la phase 3 n'existe pas.

### Voir le coaching en local

1. Lancer le site comme d'habitude (`docker compose up`) : les tables se créent au démarrage.
2. `docker compose exec backend python -m app.cli.coaching_demo` crée trois coachs de démonstration
   (comptes factices, jamais à utiliser en production) : `/coaching` est aussitôt rempli.
   `--remove` les retire.
3. Pour tester l'espace coach avec votre propre compte : `/admin/coaching`, « Créer un coach » avec
   votre identifiant Discord, puis `/coaching/espace`.
4. L'accord parental envoie un e-mail seulement si SMTP et `SITE_URL` sont renseignés ; les rappels
   Discord demandent `DISCORD_LADDER_BOT_TOKEN`. Sans eux, tout fonctionne, ces envois sont ignorés.

### Avant de fusionner dans `main` (checklist)

1. SMTP et `SITE_URL` (accord parental), `DISCORD_LADDER_BOT_TOKEN` (rappels) sur le serveur.
2. Textes légaux relus par un juriste (`LEGAL_VERSION` et `terms_version` sont déjà passés au
   2026-10-22 avec cette branche).
3. Registre des traitements mis à jour (`docs/legal.md`) : date de naissance, représentant légal,
   réservations, notes de séance.
5. Message à Riot Games envoyé (fonctionnalité déclarée avant tout paiement).

À ne pas confondre avec le poste « coach » du recrutement (`data/recruitment.ts`,
`models/application.py`) : c'est un rôle dans la structure, pas ce service payant.

## Décisions prises

| Sujet | Décision |
| --- | --- |
| Qui encaisse la commission | L'EI d'Antoine Debreil, puis la future structure déposée. Le modèle ne code donc aucune identité en dur : l'entité qui perçoit la commission vient de la configuration Stripe (compte plateforme) et des mentions légales. |
| Commission | Pourcentage prélevé **sur le prix du coach** (l'élève paie le prix affiché, le coach reçoit le prix moins la commission). Valeur par défaut **10 %**, **réglable depuis l'administration** (page Coaching, rubrique réglages) et **copiée sur chaque réservation** : changer le taux n'altère jamais les réservations existantes. |
| Prix | Fixés par chaque coach, par offre. La commission et le net perçu s'affichent au coach au moment où il saisit son prix. Plancher et plafond optionnels dans les réglages. |
| Statut des coachs | Indépendants avec SIRET au départ. Le champ `employment_type` prévoit déjà « salarié de la structure » pour plus tard (les flux de paiement différeront alors : pas de Connect, pas de commission). |
| Paiement | Stripe Connect (comptes Express, vérification d'identité par Stripe). Le Cercle ne détient jamais les fonds. |
| Mineurs | Ils peuvent réserver et payer, avec **autorisation d'un représentant légal pour tout moins de 18 ans**. Âge minimum 13 ans (à aligner sur les CGU). Date de naissance demandée à la première réservation, pas à l'inscription. |
| Récurrence | Au départ, des **séries** de N séances réservées d'un coup (pack). Pas d'abonnement. |
| Dépendance | `stripe` (SDK Python) : **à confirmer avant l'ajout** (règle de `CLAUDE.md`). |

## Périmètre par phases

0. **Cadrage** : ce document, dossier de questions pour un comptable ou un juriste,
   message à Riot, maquette des écrans.
1. **Vitrine et réservation sans paiement** : profils de coachs, disponibilités,
   offres, réservation (confirmée par le coach ou immédiate), autorisation du
   représentant légal, rappels, export `.ics`, administration. Aucun flux d'argent :
   aucun sujet Riot de monétisation.
2. **Paiement Stripe Connect** : inscription des coachs chez Stripe, Checkout,
   commission, webhooks, remboursements, factures. **Pas avant** que le produit soit
   approuvé par Riot et que les questions légales ci-dessous soient tranchées.
3. **Confort** : avis vérifiés, séances de groupe, packs, quiz « trouver mon coach »,
   synchronisation d'agenda.

Il n'y a pas de drapeau d'activation (décision d'Erwann, 2026-10-22) : le module est ouvert dès
que la branche est fusionnée dans `main`. L'entrée « Coaching » du menu (`navItems.ts`) est visible.

## Ce que voit le visiteur

- `/coaching` : liste de coachs avec filtres (rôle, champion, langue, format, prix,
  disponibilité). Chaque carte montre la **prochaine disponibilité** et réserve en un
  clic. Option « Trouver mon coach » en quelques questions (phase 3).
- `/coaching/<slug>` : profil riche (vidéo de présentation, spécialités, palmarès en
  frise, équipes coachées, offres et prix, avis vérifiés) avec un panneau de
  réservation qui reste visible au défilement.
- Réservation en trois étapes dans un tiroir : offre, créneau (fuseau horaire de
  l'élève, lisible), récapitulatif et paiement. Puis confirmation, ajout au
  calendrier (`.ics`), notification par e-mail et Discord.
- `/compte/coaching` : mes sessions (à venir, passées), annulation ou report, nouvelle
  réservation en un clic avec le même coach, factures.
- `/coach` (tableau de bord du coach) : planning, disponibilités, offres, revenus,
  état de l'inscription Stripe, notes de séance et devoirs partagés.
- Administration : validation des coachs, litiges, remboursements, réglages (taux de
  commission, délais, plancher et plafond de prix).

Direction artistique : celle du site (cf. `docs/refonte-da-saison-1.md`), variables dans
`theme.css`, composants dans `da.css`, aucune couleur en dur ailleurs.

## Modèle de données

Conventions de `app/db/schema.py` : clé `id uuid`, valeurs fermées en `varchar` + `CHECK`,
`updated_at` écrit par l'application. Montants en **centimes entiers** (jamais de
flottant), devise `EUR`. Horaires stockés en UTC (`timestamptz`), le fuseau du coach
sert seulement à interpréter ses règles hebdomadaires.

Ajout à `users` : `birth_date date` (nullable, demandée à la première réservation).

| Table | Rôle | Colonnes principales |
| --- | --- | --- |
| `coaching_settings` | Réglages modifiables en administration | `key` (unique), `value` (jsonb). Clés : `commission_bp` (1000 = 10 %), `hold_minutes`, `min_notice_hours`, `free_cancel_hours`, `min_age`, `price_min_cents`, `price_max_cents` |
| `coaches` | Profil public d'un coach | `user_id` (unique), `player_id` (lien facultatif vers la fiche joueur, ne pas fusionner), `slug`, `display_name`, `headline` / `_en`, `bio` / `_en`, `photo_url`, `banner_url`, `intro_video_url`, `languages`, `roles`, `specialties`, `timezone`, `status` (draft, pending, active, suspended), `employment_type` (independent, structure_employee), `siret`, `legal_name`, `vat_status`, `is_cercle_member` (badge de transparence), `stripe_account_id`, `stripe_charges_enabled`, `stripe_payouts_enabled` |
| `coach_references` | Palmarès, équipes coachées, expérience | `coach_id`, `kind` (achievement, team_coached, experience), `title`, `organisation`, `placement`, `year`, `url`, `sort_order`, `verified_at`, `verified_by` |
| `coach_offers` | Ce que le coach vend | `coach_id`, `title` / `_en`, `description` / `_en`, `format` (individual, group), `duration_minutes`, `price_cents`, `capacity`, `series_size`, `series_interval_days`, `is_active` |
| `coach_availability_rules` | Semaine type | `coach_id`, `weekday`, `start_time`, `end_time`, `valid_from`, `valid_until` |
| `coach_availability_exceptions` | Congés et créneaux ajoutés | `coach_id`, `starts_at`, `ends_at`, `kind` (block, extra) |
| `bookings` | Une séance | `offer_id`, `coach_id`, `series_id`, `series_index`, `starts_at`, `ends_at`, `status` (held, awaiting_guardian, awaiting_payment, confirmed, completed, cancelled, refunded, no_show), `held_until`, `price_cents`, `commission_bp`, `commission_cents`, `coach_net_cents`, `meeting_url`, `cancelled_by`, `cancel_reason` |
| `booking_participants` | Élèves d'une séance (un seul en individuel) | `booking_id`, `user_id`, `riot_account_id` (facultatif), `status`, `guardian_authorization_id` |
| `guardian_authorizations` | Accord du représentant légal | `user_id` (le mineur), `guardian_name`, `guardian_email`, `token_hash`, `expires_at`, `authorized_at`, `terms_version` |
| `payments` | Trace Stripe d'une séance | `booking_id`, `stripe_checkout_session_id`, `stripe_payment_intent_id`, `amount_cents`, `application_fee_cents`, `status`, `refunded_cents`, `payer_kind` (user, guardian), `receipt_url` |
| `stripe_events` | Idempotence des webhooks | `event_id` (unique), `type`, `processed_at` |
| `session_notes` | Compte rendu et devoirs | `booking_id`, `author_user_id`, `content`, `shared_with_student` |
| `reviews` | Avis (phase 3) | `participant_id` (unique : un avis par séance suivie), `rating` ou simple like (à trancher), `comment`, `status` de modération |
| `coach_applications` | Candidatures de coachs | `user_id`, présentation, références, `siret`, `status`. Table distincte du recrutement de la structure |

Rôles : nouvelle permission `coaching` (administration du module) dans
`app/core/permissions.py`. Être coach ne passe pas par `admin_roles` : c'est l'existence
d'une ligne `coaches` active reliée au compte.

## Règles métier

- **Créneaux** : calculés à la demande à partir des règles hebdomadaires, des
  exceptions et des réservations existantes (tout statut sauf cancelled). Aucun
  créneau n'est stocké à l'avance.
- **Réservation** : un créneau est mis de côté (`held_until`) pendant `hold_minutes` (paiement) ou
  `guardian_hold_hours` (autorisation parentale), puis libéré par une tâche
  périodique du `lifespan`. Un verrou sur la ligne du coach, pris pendant la
  réservation, empêche deux réservations simultanées du même créneau.
- **Commission** : `commission_cents = round(price_cents * commission_bp / 10000)`,
  `coach_net_cents = price_cents - commission_cents`. Calculés à la création de la
  réservation et jamais recalculés.
- **Annulation** : remboursement intégral jusqu'à `free_cancel_hours` avant la
  séance, au-delà selon la politique des CGV. Annulation par le coach : remboursement
  intégral automatique.
- **Série** : réserver N séances crée N `bookings` liées par `series_id`. Paiement en
  une fois en phase 2 ; chaque séance se rembourse indépendamment.
- **Mineurs** : à la première réservation, date de naissance. Moins de `min_age` :
  refus. Moins de 18 ans : la réservation passe en `awaiting_guardian`, un e-mail
  est envoyé au représentant avec un lien à usage unique (jeton hashé en base,
  expirant). En phase 2, ce même lien lui permet de **payer lui-même** par Stripe
  Checkout. Les séances avec un mineur se déroulent sur un canal traçable (salon
  Discord ou lien de la plateforme), jamais en messages privés hors plateforme, et
  la charte du coach le rappelle.
- **Intégrité du jeu** : le coach ne joue jamais sur le compte de l'élève, aucun
  partage de compte, aucun service de « boost ». Écrit dans les CGV et la charte du
  coach, avec signalement et suspension possibles depuis l'administration.
- **Données Riot** : les rangs affichés sur un profil de coach ou d'élève viennent de
  la base (`riot_ranks`), jamais d'un appel au rendu, et passent par le même
  limiteur que le reste (contrainte n°1 de `CLAUDE.md`). Aucune promesse de rang ou
  de résultat sur les pages.

## Stripe Connect (phase 2)

- Comptes **Express** : Stripe gère l'inscription, la vérification d'identité et les
  virements au coach. Le coach renseigne SIRET et statut de TVA dans son profil ;
  Stripe le vérifie de son côté.
- Paiement par **Checkout** (page hébergée par Stripe : aucune donnée de carte ne
  transite par nos serveurs) avec `application_fee_amount = commission_cents`.
  Type de charge (directe sur le compte du coach ou « destination » depuis la
  plateforme) **à trancher avec le comptable** : il détermine qui est le
  vendeur sur la facture et qui supporte les litiges bancaires.
- **Webhooks** (`/api/stripe/webhook`, signature vérifiée, idempotence par
  `stripe_events`), jamais de scrutation : `checkout.session.completed`,
  `charge.refunded`, `account.updated`, `charge.dispute.created`.
- Remboursements déclenchés depuis le site (annulation, litige), jamais à la main
  chez Stripe sans trace dans notre base.
- Variables d'environnement : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`. Jamais en dur, jamais dans un `.env` committé.
- Environnement de test Stripe pour tout le développement.

## API (esquisse)

Préfixe `/api/coaching` : `GET /coaches`, `GET /coaches/{slug}`,
`GET /coaches/{slug}/slots?from=&to=` (créneaux libres), `POST /bookings`,
`GET /me/bookings`, `POST /bookings/{id}/cancel`, `POST /guardian/{token}`.
Espace coach : `/coaching/me/profile`, `/offers`, `/availability`, `/bookings`,
`/notes`, `/stripe/onboarding`. Administration : `/admin/coaching/coaches`,
`/applications`, `/bookings`, `/settings`, `/refunds`. Les modifications de
modération et de réglages passent par le journal d'audit existant
(`docs/journal-audit.md`, nouveaux `entity_type` : `coach`, `coaching_settings`,
`booking`).

## Notifications

Réutilisation de l'existant : e-mail (`app/services/mailer.py`) et bot Discord
(`app/services/discord_bot.py`). Confirmation, rappel 24 h et 1 h avant (tâche
périodique du `lifespan`, pas de Celery), annulation, demande d'autorisation
parentale, nouvelle réservation côté coach.

## Légal et conformité (à traiter avant la phase 2)

**Riot Games** ([Developer API Policy](https://support-developer.riotgames.com/hc/en-us/articles/22698735834515))
- Monétiser suppose un produit enregistré et en statut Approved ou Acknowledged. La
  clé de production est encore en demande (`docs/a-faire.md`) : pas de paiement avant.
- Un niveau gratuit doit exister (classement, équipes, actualités : c'est le cas), le
  contenu payant doit être transformatif et le prix non abusif.
- Le boosting déguisé en coaching est cité comme exemple d'atteinte à l'intégrité du
  jeu dans la politique 2XKO ; à **vérifier sur la politique LoL**. Dans tous les
  cas, interdit dans les CGV (cf. règle « Intégrité du jeu »).
- Déclarer la fonctionnalité à Riot avant le lancement (message à rédiger).
- Illustrations Riot en contexte commercial : à vérifier dans leur politique de
  propriété intellectuelle. Le pied de page `riot-legal-disclaimer.txt` reste
  obligatoire.

**Conflits d'intérêts**
- Le Cercle tient à la fois une structure, un classement et une place de marché dont
  il touche une commission. Un coach lié au Cercle porte le badge
  `is_cercle_member`. Aucune mise en avant payante ; critères de tri affichés.
- Loyauté des plateformes (Code de la consommation, art. L111-7) : indiquer les
  critères de référencement et de classement, la qualité de professionnel des
  coachs et la commission.
- Avis : uniquement d'élèves ayant suivi une séance, mention « avis vérifié ».
- Règle à fixer pour le coaching d'un membre de la même équipe ou d'un concurrent
  direct.

**Argent, fiscalité, statuts** (à faire valider par un comptable ou un juriste)
- Les commissions sont le chiffre d'affaires de l'EI d'Antoine : seuils de TVA,
  micro-entreprise et assurance à vérifier. `vatNumber` est vide dans `entity.ts`.
- Ne jamais détenir les fonds des clients (service de paiement réglementé) : c'est le
  rôle de Stripe.
- Coachs indépendants : le Cercle ne leur impose ni horaires ni méthodes, sous peine de
  requalification en salariat.
- DAC7 : déclaration annuelle des revenus des vendeurs par les opérateurs de
  plateforme. Répartition des obligations avec Stripe et seuils applicables aux
  services : à confirmer.
- CGV, information sur le droit de rétractation (14 jours, renonciation expresse si
  exécution immédiate), politique d'annulation, médiation de la consommation, prix
  TTC, factures.

**Mineurs** : validité du contrat avec accord du représentant légal (case
d'attestation seule ou validation par lien, à faire confirmer), sécurité des échanges
coach et mineur, minimisation des données.

**RGPD** : nouvelles données (date de naissance, e-mail du représentant, paiements,
notes de séance, historique des réservations). À la mise en œuvre : mettre à jour
`frontend/src/legal/documents.ts`, `LEGAL_VERSION` et `TERMS_VERSION`, ajouter CGV
du coaching et charte du coach, Stripe comme sous-traitant, durées de conservation
(autorisations parentales, notes, factures).

## Tests prévus

Calcul des créneaux (fuseaux, passage heure d'été, exceptions), absence de
chevauchement sous concurrence, arrondi de la commission, snapshot du taux,
libération des créneaux expirés, flux d'autorisation parentale (jeton expiré, réutilisé),
idempotence des webhooks Stripe.

## Questions ouvertes

- Type de charge Stripe (directe ou destination) et traitement de la TVA : comptable.
- Âge minimum exact (13 ans proposé) : à aligner sur les CGU actuelles.
- Avis : note sur 5 ou simples likes comme sur les actualités.
- Visio : salon Discord créé par le bot ou lien libre du coach ; enregistrement des
  séances autorisé ou non.
- Élèves : compte Riot lié obligatoire ou non, et accès du coach à l'historique.
- Validation des coachs : entretien, vérification du palmarès, qui décide.
- Politique d'annulation chiffrée (délai de remboursement intégral).
