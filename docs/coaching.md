# Coaching payant (Lot 2)

Place de marché de coaching League of Legends : des coachs indépendants (SIRET) vendent leurs séances,
l'élève réserve un créneau et paie par Stripe Checkout directement sur le compte du coach, Le Cercle
prélève 10 % et paie tous les frais Stripe. Base de développement : `docs/coaching-cahier-des-charges.md`
(v1.0). Ce fichier décrit ce qui est livré, les écarts avec le cahier, l'exploitation et la mise en production.

## État

| Jalon | Contenu | État |
| --- | --- | --- |
| J1 | Schéma, réglages, rôles | livré |
| J2 | Client Stripe `httpx`, comptes connectés, webhook Connect | livré (testé avec un faux Stripe) |
| J3 | Agenda, calendrier, réservation, verrou | livré |
| J4 | Checkout, confirmation, expiration, annulations, remboursements | livré |
| J5 | Frontend public, mes séances, espace coach | livré |
| J6 | Mineurs (accord et paiement du représentant légal) | livré |
| J7 | Administration, export, journal, indicateurs, alertes | livré |
| J8 | Textes légaux (premiers jets), plan du site, documentation | livré, textes **à valider par un juriste** |
| J9 | Recette en mode test Stripe | à faire par Erwann (cf. « Recette ») |

Livré en une seule PR (choix d'Erwann), un commit par groupe de jalons.

## Où est le code

| Couche | Fichiers |
| --- | --- |
| Schéma | `backend/app/db/schema.py` (tables `coaching_settings` à `coaching_audit_log`) |
| Règles pures | `backend/app/services/coaching_rules.py` : montants, âge, fuseaux, créneaux, calendrier |
| Métier | `coaching.py` (réglages, coachs, offres, agenda), `coaching_bookings.py` (réservation, paiement, remboursements, mineurs), `coaching_stripe.py` (comptes connectés, webhook), `coaching_stripe_api.py` (client REST), `coaching_notify.py` (Discord, e-mails, `.ics`), `coaching_tasks.py` (tâche périodique), `coaching_audit.py` |
| API | `backend/app/api/coaching.py` (public, élève, représentant, webhook), `coaching_coach.py` (espace coach), `coaching_admin.py` (administration), `coaching_common.py` (réponses sans champ privé) |
| Frontend | `pages/Coaching.tsx`, `CoachProfile.tsx`, `CoachingBooking.tsx`, `MySessions.tsx`, `ParentConsent.tsx`, `CoachSpace.tsx`, `admin/AdminCoaching.tsx`, `admin/AdminCoachDetail.tsx`, `components/coaching/*`, `data/coaching.ts`, `i18n/coaching.ts`, `lib/coachingTime.ts`, `styles/coaching.css`, `legal/coaching.ts` |
| Tests | `backend/tests/test_coaching_rules.py`, `test_coaching_stripe_api.py`, `test_api_coaching.py` |

Aucune dépendance ajoutée : Stripe est appelé par l'API REST avec `httpx` (en-tête `Stripe-Version` sur chaque
appel), la tâche périodique tourne dans le `lifespan` FastAPI.

## Rôles et visibilité

- **Responsable coaching** (rôle `coaching`, page Permissions ou administrateur) : toute l'administration du coaching.
- Le coaching est ouvert à tous : entrée de menu, pied de page (CGV et charte) et plan du site. Il n'y a pas
  de bêta privée : les essais se font sur l'environnement de recette (`docs/deploiement-vps.md`), avec des
  clés Stripe de test.
- Un profil n'est visible du public qu'une fois « Actif » ; en brouillon, seul le coach le voit. L'espace
  coach a un aperçu « vue élève » de son calendrier.

## Parcours

**Élève majeur.** Liste (ordre alphabétique) → profil → offre → créneau (calendrier dans son fuseau) →
récapitulatif, date de naissance la première fois, cases obligatoires (CGV, pas de partage de compte ni de
boost, compte LoL actif, exécution / rétractation, « non remboursable » à moins de 24 h) → Stripe Checkout →
retour sur `/coaching/reservation/<id>` (confirmation par relecture si le webhook n'est pas arrivé) → MP
Discord, coordonnées du coach, `.ics`. Sans connexion, choisir un créneau mène à la connexion puis revient sur
le même créneau. Paiement abandonné : le créneau reste gardé 30 min, avec « Reprendre le paiement » et
« Libérer le créneau ».

**Élève mineur (13 à 17 ans).** Âge calculé à la date de la séance. Sans accord valable : séance
`pending_parent`, e-mail au représentant avec `/coaching/accord/<jeton>` (jeton de 32 octets, seul son
SHA-256 est stocké), créneau gardé 48 h. Le représentant lit le récapitulatif, coche et clique « Je donne mon
accord » (jamais à l'ouverture du lien), puis paie ; il peut rouvrir une session de paiement tant que les
48 h courent. Accord valable 12 mois : les réservations suivantes passent directement en attente de
paiement par le représentant (nouvel e-mail). Moins de 13 ans : refus, rien n'est conservé.

**Coach.** Créé en brouillon par l'administration (compte du site existant). Il complète son profil, ses
offres (décomposition du prix en direct), ses disponibilités semaine par semaine (agenda ci-dessous), son
inscription Stripe (« Configurer mes paiements »), puis demande la validation. L'administration l'active.
Il est réservable quand il est actif, que Stripe accepte les paiements et que son SIRET est renseigné.

**Profil public du coach.** Photo (par défaut celle du compte du site, c'est-à-dire la photo Discord ; le coach
peut en importer une autre, comme sa bannière), présentation, bannière, postes, langues, spécialités, localisation, plus :
« Pour qui » (public visé : ranked, tournois amateurs, semi-pro…), « Joueurs accompagnés » (cités avec leur
accord, cf. charte du coach), « Avant ta séance » (prérequis et préparation, affichés seulement au moment de réserver) et
des liens publics (site, Instagram, X, YouTube, Twitch, TikTok ; http(s) uniquement). Le Discord et le lien de
visio restent privés (donnés après paiement). Une photo ou une bannière dont le lien ne mène pas à une image
(page web, lien expiré) retombe sur les initiales ou le décor par défaut, et le champ d'import le signale.

**Page d'un coach.** Profil à gauche, panneau de réservation ancré à droite. Le panneau ne dépasse jamais la
hauteur de l'écran et défile à l'intérieur (en-tête fixe) ; une fois l'offre choisie, la liste des offres se replie
sur l'offre retenue (« Changer d'offre ») pour laisser la place au calendrier et au récapitulatif. Parcours et
joueurs accompagnés sont côte à côte. Sur mobile, le panneau suit le profil, sans ancrage.

**Administration.** Coachs (statut, badge, adresse, références à vérifier, compte Stripe),
séances (filtres, annulation avec motif et remboursement total ou partiel, absence du coach, clôture,
export de preuves JSON), paiements (remboursement, relance d'un remboursement refusé), litiges,
réglages, indicateurs (dont frais Stripe et marge estimés), export CSV DAC7, journal.

## Argent et Stripe

- Comptes connectés créés **avec les propriétés `controller`** (frais et pertes à la charge de la plateforme,
  tableau de bord Express, collecte des informations par Stripe, versements hebdomadaires le lundi).
  `controller[fees][payer]` ne se fixe qu'à la création : aucun compte n'est créé autrement.
- Paiement direct : session Checkout sur le compte du coach (`Stripe-Account`), commission en
  `payment_intent_data[application_fee_amount]`, clé d'idempotence `booking-<id>-checkout-<n>`.
- Montants en centimes, commission arrondie au centime (demi vers le haut), copiés sur la séance : un
  changement de prix ou de taux ne touche jamais une séance existante.
- Remboursement : ligne `refunds` écrite et validée, puis `POST /v1/refunds` avec `refund_application_fee=true`
  et `Idempotency-Key: refund-<id>`. Refus de Stripe : remboursement « refusé », relançable avec la même clé.
- Webhook Connect unique `POST /api/coaching/stripe/webhook` : signature vérifiée (5 min de tolérance),
  idempotence par `stripe_events`, événements traités : `checkout.session.completed`,
  `checkout.session.expired`, `charge.refunded`, `charge.dispute.*`, `account.updated`, `payout.failed`.
  Les notifications partent après validation ; un échec d'envoi ne fait jamais échouer le webhook.

## Notifications

- MP Discord par le **bot du classement** (`DISCORD_LADDER_BOT_TOKEN`) : confirmation (élève et coach),
  annulation, remboursement, rappels 24 h et 1 h. Un membre qui n'accepte pas les MP du serveur ne les reçoit
  pas (journalisé, jamais bloquant).
- Alertes dans `DISCORD_COACHING_ALERTS_CHANNEL_ID` par le **bot de modération** (`DISCORD_BOT_TOKEN`) :
  litige, versement échoué, compte coach qui ne peut plus encaisser, remboursement automatique, remboursement
  refusé, annulations répétées (3 en 30 jours), absence du coach signalée, remboursement d'un coach suspendu.
- E-mails au représentant légal : demande d'accord, confirmation de paiement (`.ics` joint). Exigent
  `SMTP_HOST`, `SMTP_FROM` (ou `SMTP_USER`) et `SITE_URL`.

## Variables d'environnement

| Variable | Rôle | Production |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | Clé secrète de la plateforme | `sk_live_…` du compte d'Antoine |
| `STRIPE_API_VERSION` | Version d'API figée | `2025-09-30.clover` (ou la version du tableau de bord) |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | Secret de l'endpoint Connect | `whsec_…` de l'endpoint de production |
| `DISCORD_COACHING_ALERTS_CHANNEL_ID` | Salon des alertes | salon privé de l'équipe |
| `COACHING_TASK_INTERVAL_SECONDS` | Fréquence de la tâche périodique | `60` |
| `COACHING_ALLOW_SELF_BOOKING` | Débogage : un coach réserve chez lui (ignoré avec une clé `sk_live_`) | `false` |
| `SITE_URL` | Liens des e-mails, MP, retours Stripe | `https://www.le-cercle-esport.fr` |
| `SMTP_HOST`, `SMTP_FROM`, … | E-mails au représentant légal | adresse du Cercle (cf. `mise-en-production-recrutement.md`) |
| `DISCORD_LADDER_BOT_TOKEN`, `DISCORD_BOT_TOKEN` | MP et alertes | déjà en place |

## En local (mode test)

1. Tableau de bord Stripe en **mode test** : activer Connect, remplir le profil de plateforme, copier la clé
   secrète de test dans `STRIPE_SECRET_KEY`. Activer aussi **« Accounts v1 support »** dans Paramètres >
   Développeurs > Politiques d'API (https://dashboard.stripe.com/settings/developers/api-policies) : les
   plateformes récentes refusent sinon `POST /v1/accounts` (« Stripe no longer recommends Accounts v1… »).
2. Relayer les événements Connect vers le backend local (les versions récentes de la Stripe CLI exigent la
   liste des événements avec `--events`) :
   ```
   stripe listen --forward-connect-to localhost:8000/api/coaching/stripe/webhook --events checkout.session.completed,checkout.session.expired,charge.refunded,charge.dispute.created,charge.dispute.updated,charge.dispute.closed,account.updated,payout.failed
   ```
   Copier le `whsec_…` affiché dans `STRIPE_CONNECT_WEBHOOK_SECRET`, redémarrer le backend et laisser la
   commande tourner pendant les tests.
3. Administration > Permissions : se donner le rôle « Responsable coaching » (ou être administrateur), puis
   Administration > Coaching > Nouveau coach.
4. Cartes de test : `4242 4242 4242 4242` (succès), `4000 0000 0000 0002` (refusée), `4000 0000 0000 0259`
   (litige). Inscription Stripe d'un coach en test : données de test proposées par Stripe.

Si la création d'un compte connecté échoue en mode test (propriétés refusées, profil de plateforme
incomplet), c'est un point d'arrêt du cahier (2.3) : vérifier la configuration Connect avant d'aller plus loin.

## Passage en production Stripe (compte d'Antoine)

1. Compte Stripe de production au nom de l'EI : activité déclarée, identité et IBAN d'Antoine (point L9).
2. Activer Connect en production, remplir le profil de plateforme (secteur, site, description du service de
   mise en relation), choisir les comptes Express et accepter que la plateforme paie les frais. Activer
   « Accounts v1 support » dans les politiques d'API (même réglage qu'en test, propre à chaque mode).
3. Moyens de paiement activés pour les comptes connectés : cartes, Apple Pay, Google Pay.
4. Développeurs > Webhooks > ajouter un endpoint **« Événements des comptes connectés »** :
   `https://<domaine>/api/coaching/stripe/webhook`, événements `checkout.session.completed`,
   `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.updated`,
   `charge.dispute.closed`, `account.updated`, `payout.failed`. Copier son secret.
5. Sur le VPS, dans `.env` : `STRIPE_SECRET_KEY=sk_live_…`, `STRIPE_CONNECT_WEBHOOK_SECRET=whsec_…`, `SITE_URL`,
   SMTP, salon d'alertes ; puis `docker compose -f docker-compose.prod.yml up -d backend`.
6. Les comptes connectés de test n'existent pas en production : chaque coach refait « Configurer mes
   paiements » (l'administration peut recréer le compte depuis la fiche du coach).
7. Les points L1, L2 et L5 réglés avant la mise en production (le merge rend le coaching public) ; puis un
   paiement réel de faible montant suivi d'un remboursement pour valider la chaîne de production.

Changement d'entité (EI vers une autre structure) : nouveau compte Stripe, nouvelles clés, et réinscription
de tous les coachs (les comptes connectés sont rattachés à la plateforme).

## Exploitation

- Tâche périodique (60 s) : séances en attente dont la garde est dépassée → `expired` et session Stripe
  expirée (la confirmation l'emporte si elle a été payée entre-temps) ; rappels ; purges quotidiennes
  (`stripe_events` 12 mois, demande parentale non acceptée 30 jours après expiration, preuve d'accord 12 mois
  après la fin de validité).
- Une séance confirmée à venir verrouille l'agenda : impossible de fermer sa plage sans l'annuler d'abord.

## Agenda du coach, semaine par semaine

Pas de semaine type ni d'exceptions : chaque semaine se prépare à part, et seules les plages datées ouvertes
par le coach sont proposées aux élèves (`coach_slots` : date, début et fin en heure locale du coach, en minutes,
demi-heures entre 06:00 et 24:00).

- **Grille** (onglet Calendrier > Mes disponibilités) : lundi à dimanche sur toute la hauteur de l'écran, sans
  défilement, plages en blocs. Cliquer-glisser ouvre (ou ferme, si l'on part d'une plage ouverte), sur plusieurs
  jours d'un coup. Les jours passés ne se modifient plus. Enregistrement explicite, résumé des changements.
- **Navigation** : flèches et bandeau des 8 semaines à venir (heures déjà prévues, « à préparer » sinon),
  jusqu'à un an.
- **Semaine type à la demande** : « Reprendre la semaine précédente » (dans la grille, à enregistrer) et
  « Copier vers... » (jusqu'à 12 semaines, qui sont remplacées jour par jour ; les séances confirmées d'une
  semaine cible restent ouvertes).
- **Séances** : réservées (aplat noir, cadenas si confirmée à venir) et en cours de paiement (hachures),
  affichées dans la grille, sans identité.
- **Couleurs, communes au coach et à l'élève** : disponible (lavis doré), réservé (noir), en cours de
  réservation (hachures), ma séance (rouge clair), créneau choisi (rouge). Chaque bloc porte aussi son libellé
  (jamais la couleur seule) et la légende reste affichée.

API (`/api/coaching/coach`) : `GET /availability?week=AAAA-MM-JJ` (plages, séances et semaines préparées),
`PUT /availability/week` (`week`, `slots` ; refusé en 409 si une séance confirmée n'y tiendrait plus),
`POST /availability/copy` (`from_week`, `to_weeks`).

Les anciennes tables `coach_weekly_slots` et `coach_exceptions` ne sont plus lues ni écrites, et leurs données
ne sont pas reprises (le coaching n'était pas encore en production). Une fois le déploiement validé :
`DROP TABLE IF EXISTS coach_weekly_slots, coach_exceptions;`
- Litige : Stripe envoie l'alerte, l'administration télécharge l'export de preuves de la séance et répond dans
  le tableau de bord Stripe. Le site n'envoie pas de preuves.

## Écarts et décisions à valider

Le cahier a été suivi ; ces points l'interprètent ou le complètent :

1. **Heures de l'agenda en minutes.** `coach_slots` garde les noms `start_local` / `end_local` mais en
   minutes depuis minuit (`smallint`, 0 à 1440) plutôt qu'en `time` : Python ne sait pas représenter 24:00.
   L'agenda se prépare semaine par semaine (plages datées) au lieu d'une semaine type avec exceptions.
2. **`stripe_events.stripe_event_id`** porte l'identifiant Stripe (unique), la clé primaire restant l'`id uuid`
   de la convention du dépôt.
3. **`PUBLIC_BASE_URL` = `SITE_URL`** (variable existante) ; à défaut, l'hôte de la requête.
4. **Mineur avec un accord valable** : la séance passe directement en attente de paiement, garde de 48 h, et
   un e-mail part au représentant pour payer (lecture combinée des sections 7.3 et 7.4). **À confirmer.**
5. **Retour de paiement du représentant** sur `/coaching/accord/<jeton>` (il n'a pas de compte) au lieu de
   `/coaching/reservation/<id>`.
6. **Date de naissance figée à la première saisie** (même si la réservation échoue ensuite) : un mineur ne
   peut pas réessayer avec une autre date. Elle n'est jamais renvoyée, même à l'élève.
7. **Calendrier** : paramètre supplémentaire `tz` (fuseau du navigateur, pour caler la semaine) ; seules les
   cellules non fermées sont renvoyées ; la pause après une séance apparaît « fermée ».
8. **`expires_at` de Checkout** = maintenant + 31 min (30 min minimum chez Stripe, plus une marge de latence).
9. **Profil public** : visible pour un coach actif (réservable ou non, avec message) ou suspendu (message) ;
   brouillon et en attente seulement pour le coach lui-même.
10. **Non précisés par le cahier** : signalement de l'absence du coach jusqu'à 7 jours après le début ;
    alerte « annulations répétées » à 3 annulations en 30 jours ; l'administration peut aussi annuler une
    réservation en attente de paiement ; frais Stripe estimés à 1,5 % + 0,25 € dans les indicateurs.
11. **Solde négatif d'un coach** : pas d'événement dédié dans la liste du cahier ; l'alerte part sur
    `account.updated` quand le compte ne peut plus encaisser, et sur tout remboursement d'un coach suspendu.
12. **Libellés des cases** (exécution / rétractation, CGV, charte) : premiers jets, à remplacer par les
    libellés du juriste (L2, L3). Le médiateur (L1) est marqué « À COMPLÉTER » dans les CGV.
13. Le classeur `docs/Mapping_BDD_Le_Cercle_v1.1.xlsx` n'a pas été mis à jour avec les tables du coaching.

## Recette (mode test Stripe)

Couverts par les tests automatisés (`pytest`, faux Stripe) : CA-03, 05 (API), 06, 07, 09 à 11, 13 et 14
(API), 15 et 16 (API), 18 à 28, 31 à 36 (API). Restent à vérifier à la main, en interface et avec le vrai
Stripe de test : CA-01 à 05, 08 (carte refusée), 12, 15 (redirection Stripe réelle), 17, 25 en interface,
29 (mobile 360 px), 30 (clavier seul), et l'apparence générale (thèmes clair et sombre).

## Points légaux (section 15 du cahier)

Bloquent la mise en production : **L1** (médiateur de la consommation), **L2** (qualification du droit de
rétractation), **L5** (coaching payant déclaré dans la demande de clé Riot de production). À traiter avant ou
peu après l'ouverture : L3 (informations de la plateforme), L4 (TVA, facturation de la commission), L6 (DAC7,
avec l'export CSV), L7 (parcours des mineurs), L8 (RC pro), L9 (compte Stripe de production).
