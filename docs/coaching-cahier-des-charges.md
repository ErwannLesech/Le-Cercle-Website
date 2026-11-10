# Cahier des charges - Coaching payant (Lot 2) - v1.0

| | |
| --- | --- |
| Projet | Place de marché de coaching League of Legends sur le site du Cercle, paiement Stripe Connect |
| Version | 1.0 (base de développement de la première version) |
| Date | 2026-11-10 |
| Porteur | Erwann Lesech |
| Titulaire du compte Stripe | Antoine, au nom de son entreprise individuelle (EI) |
| Branche | `feat/coaching` |
| Destinataire | Claude Code (développement), puis Antoine, juriste, comptable (section 15) |

Ce document se suffit à lui-même. Il remplace `docs/coaching.md` et les questionnaires précédents. Toute règle
absente ici n'est pas à inventer : signaler et demander (section 2.3).

---

## 1. Résumé

Des coachs indépendants (avec SIRET) proposent des séances de coaching LoL sur le site. Un élève connecté choisit
une offre et un créneau dans le calendrier du coach, puis paie par Stripe Checkout. **Le coach est le vendeur**
(paiement direct sur son compte Stripe). **Le Cercle prélève 10 %** de commission et **supporte tous les frais
Stripe** : le coach touche toujours exactement 90 % du prix. En cas de remboursement, l'élève récupère tout, le
coach revient à zéro, et **seule la structure perd les frais Stripe** déjà payés.

---

## 2. Règles de travail pour Claude Code

### 2.1 Avant d'écrire du code
1. Lire le dépôt : structure backend (FastAPI), frontend (React, TypeScript), outil de migration, modèle
   utilisateur, **mécanisme de connexion**, rôles d'administration existants, intégration Discord existante
   (bot, MP), **mécanisme d'envoi d'e-mails s'il existe**, `theme.css`, `docs/legal.md`, tests existants.
2. Lire le code coaching existant (tables `coaches`, `coach_offers`, `bookings`, séries...) et le refaire selon
   la section 6 : la version précédente n'est pas à conserver si elle contredit ce document.
3. Résumer en quelques lignes ce qui a été trouvé et les écarts avec ce document, avant le jalon J1.

### 2.2 Contraintes
- Aucune dépendance ajoutée (backend ni frontend). Stripe par l'API REST avec `httpx`, corps
  `application/x-www-form-urlencoded`, en-tête `Stripe-Version: $STRIPE_API_VERSION` sur chaque appel.
- Tâches périodiques dans le `lifespan` FastAPI (pas de worker externe).
- Aucun secret dans le dépôt ni dans les journaux. Aucune donnée fictive ni de démonstration dans le dépôt.
- `ruff`, types sur les fonctions publiques ; `eslint`, TypeScript strict ; aucune couleur en dur (`theme.css`).
- Commits Conventional Commits, auteur Erwann Lesech ; aucun tiret cadratin dans la codebase.
- PR ouvertes vers `main`, **jamais fusionnées** par Claude Code.

### 2.3 Points d'arrêt (s'arrêter et demander)
- La création d'un compte connecté avec les paramètres de la section 5.2 échoue en mode test (configuration
  Connect du compte de la plateforme incomplète, propriétés refusées).
- Une règle de ce document contredit le code existant d'une façon qui oblige à casser une fonctionnalité en place.
- Le site n'a aucun moyen d'envoyer un e-mail et la configuration SMTP de l'annexe A n'est pas posée (J5).
- Toute ambiguïté sur un montant, un remboursement ou une donnée de mineur.

---

## 3. Périmètre de la première version

**Inclus**
- Liste des coachs (filtres poste, langue ; prochain créneau ; tri alphabétique, aucune mise en avant).
- Profil coach : identité, présentation, faits en grille 2 x 2 (postes, langues, spécialités, localisation),
  parcours et références (vérifiées par l'admin), méthode en étapes, offres, badges, calendrier à droite (50 %).
- Calendrier semaine côté élève, états et légende, réservation, paiement Checkout, confirmation, `.ics`,
  coordonnées du coach (Discord ou lien de visio) après paiement.
- « Mes séances » : à venir, passées, annulation, compte rendu.
- Mineurs (13 à 17 ans) : accord et paiement par un représentant légal, par e-mail.
- Espace coach : profil, offres, grille d'édition des disponibilités, exceptions, inscription Stripe et lien vers
  son tableau de bord Express, séances (annuler, clôturer, élève absent, compte rendu), statistiques simples,
  téléversement photo et bannière.
- Administration : création des coachs, statuts, badges, vérification des références, réglages, séances,
  paiements, remboursements, litiges, rôle de bêta-testeur, journal d'audit, export des revenus.
- Notifications Discord (confirmation, annulation, rappels 24 h et 1 h), alertes admin dans un salon Discord.
- Textes légaux (CGV coaching, charte du coach, confidentialité mise à jour), plan du site.
- Tests automatisés.

**Exclu** : avis, packs et abonnements, report de séance (annuler puis réserver), messagerie, appel découverte
gratuit, offres gratuites, séances multi-réservants, agenda externe, codes promo, multi-devises, coachs
salariés, application mobile, versement instantané.

---

## 4. Acteurs, rôles et visibilité

| Acteur | Peut | Ne peut pas |
| --- | --- | --- |
| Visiteur | Voir liste, profils, calendriers (si public) | Réserver |
| Élève connecté | Réserver, payer, annuler selon la politique, voir ses séances | Voir qui a réservé un créneau ; voir les coordonnées du coach avant paiement |
| Bêta-testeur (rôle `coaching_beta`) | Comme un élève pendant la bêta privée | |
| Représentant légal | Via un lien personnel sans compte : lire le récapitulatif, accepter, payer | Voir autre chose que la demande concernée |
| Coach | Gérer son profil, offres, agenda, séances ; voir pseudo et avatar de ses élèves et la note de réservation | Se valider, changer le prix d'une séance réservée, voir la date de naissance d'un élève, réserver chez lui-même |
| Admin (rôle `coaching`) | Tout ce qui précède côté gestion, remboursements, suspension, réglages, rôle bêta | Modifier un paiement dans Stripe depuis le site |

**Garde-fou d'ouverture.** Variable `COACHING_PUBLIC` (défaut `false`).
- `false` : `/coaching`, les profils et les routes publiques coaching répondent 404 sauf aux admins et aux
  comptes `coaching_beta` ; rien dans la navigation ni le plan du site. Les paiements sont réels (bêta privée).
- `true` : public. Passage décidé par Antoine après les points légaux bloquants (section 15).

---

## 5. Argent et Stripe

### 5.1 Principe
- Comptes connectés de type Express (inscription et vérification d'identité hébergées par Stripe, tableau de
  bord Express pour le coach), créés **avec les propriétés `controller`** (et non `type=express`), afin que la
  plateforme paie les frais Stripe des paiements directs.
- Paiement direct : la session Checkout est créée **sur le compte du coach** (`Stripe-Account: acct_...`).
- Commission prélevée par `payment_intent_data[application_fee_amount]`.

### 5.2 Création du compte d'un coach

`POST /v1/accounts`
```
country=FR
email=<e-mail fourni par l'admin à la création, facultatif>
business_type=individual
capabilities[card_payments][requested]=true
capabilities[transfers][requested]=true
controller[fees][payer]=application
controller[losses][payments]=application
controller[requirement_collection]=stripe
controller[stripe_dashboard][type]=express
settings[payouts][schedule][interval]=weekly
settings[payouts][schedule][weekly_anchor]=monday
metadata[coach_id]=<id>
```
`controller[fees][payer]` ne peut être fixé qu'à la création : ne jamais créer de compte sans ces paramètres.
Ensuite :
- `POST /v1/account_links` (`account`, `type=account_onboarding`, `refresh_url`, `return_url` vers l'espace coach).
- Au retour et sur `account.updated` : `GET /v1/accounts/{id}`, stocker `charges_enabled`, `payouts_enabled`,
  `details_submitted`, `requirements.currently_due` (liste affichée au coach).
- `POST /v1/accounts/{id}/login_links` à la demande pour ouvrir le tableau de bord Express.

### 5.3 Calcul des montants (en centimes, entiers)

```python
def compute_amounts(price_cents: int, commission_bps: int) -> tuple[int, int]:
    """commission_bps : 1000 = 10 %. Arrondi au centime, demi vers le haut."""
    commission = (price_cents * commission_bps + 5000) // 10000
    return commission, price_cents - commission  # (commission, net_coach)
```
- 25 € : commission 250, net coach 2250. La plateforme reçoit 250 et Stripe débite ses frais du solde de la
  plateforme.
- Copier sur la séance au moment de la réservation : `price_cents`, `commission_bps`, `commission_cents`,
  `coach_net_cents`. Une modification ultérieure du prix ou du taux ne touche jamais une séance existante.

### 5.4 Session de paiement

`POST /v1/checkout/sessions` avec `Stripe-Account: <acct coach>` et `Idempotency-Key: booking-<id>-checkout-<n>`
```
mode=payment
line_items[0][quantity]=1
line_items[0][price_data][currency]=eur
line_items[0][price_data][unit_amount]=<price_cents>
line_items[0][price_data][product_data][name]=<titre offre> - <nom coach> - <date locale>
payment_intent_data[application_fee_amount]=<commission_cents>
payment_intent_data[metadata][booking_id]=<id>
metadata[booking_id]=<id>
client_reference_id=<booking_id>
expires_at=<maintenant + 30 min>          # minimum autorisé par Stripe
success_url=<PUBLIC_BASE_URL>/coaching/reservation/<id>?session_id={CHECKOUT_SESSION_ID}
cancel_url=<PUBLIC_BASE_URL>/coaching/<slug coach>?annule=<id>
locale=auto
```
Moyens de paiement : ceux activés dans le tableau de bord (cartes, Apple Pay, Google Pay) ; ne pas passer
`payment_method_types`. 3-D Secure et Radar : défauts Stripe. L'e-mail du payeur n'est pas stocké.

### 5.5 Confirmation
Une séance passe à `confirmed` dès que l'un des deux arrive en premier (traitement idempotent) :
- webhook `checkout.session.completed` avec `payment_status=paid` ;
- retour sur `success_url` : `GET /v1/checkout/sessions/{id}` (avec `Stripe-Account`) et même vérification.
On enregistre `payment_intent`, `charge` et l'identifiant de commission dans `payments`.

### 5.6 Expiration
- Tâche toutes les minutes : séance `pending_payment` dont la garde est dépassée, passage à `expired`, créneau
  libéré, `POST /v1/checkout/sessions/{id}/expire` si la session est encore ouverte (ignorer l'erreur si déjà
  expirée ou payée ; dans ce dernier cas la confirmation l'emporte).
- Webhook `checkout.session.expired` : même effet.
- Paiement reçu sur une séance déjà `expired` (course rare) : si le créneau est encore libre, confirmer ; sinon
  rembourser intégralement et automatiquement, alerte admin.

### 5.7 Remboursements

`POST /v1/refunds` avec `Stripe-Account`, `Idempotency-Key: refund-<refund_id>`
```
payment_intent=<pi>
amount=<centimes>                 # omis = total
refund_application_fee=true       # la commission revient au coach, au prorata si partiel
metadata[booking_id]=<id>
metadata[refund_id]=<id>
```
Résultat pour un remboursement total de 25 € : l'élève récupère 25 € ; le compte du coach rend 25 € et récupère
2,50 € de commission, soit un solde net nul sur la séance ; la plateforme rend 2,50 € et a déjà payé les frais
Stripe, que Stripe ne restitue pas. **La perte est uniquement pour la structure.**

Si le solde du coach est insuffisant (versement déjà parti), Stripe le met en négatif et le récupère sur ses
encaissements suivants ; en dernier recours la plateforme couvre (`losses.payments=application`). Alerte admin
sur `account.updated` ou `balance` négatif signalé, et sur tout remboursement concernant un coach suspendu.

### 5.8 Litiges
Webhooks `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed` : table `disputes`, alerte
Discord, lien vers Stripe. Les frais de litige et les pertes non recouvrables sont à la charge de la plateforme.
Le site n'envoie pas de preuves à Stripe ; il fournit à l'admin un export de preuves de la séance (horodatages,
cases cochées avec version des textes, clôture par le coach, compte rendu).

### 5.9 Webhook
- Un seul endpoint **Connect** (événements des comptes connectés), secret `STRIPE_CONNECT_WEBHOOK_SECRET` :
  `POST /api/coaching/stripe/webhook`.
- Vérification de la signature `Stripe-Signature` (HMAC SHA-256 de `"{t}.{corps brut}"`, comparaison à temps
  constant, tolérance 5 min). Signature invalide : 400, rien modifié, trace journalisée.
- Idempotence : `stripe_events.id` unique ; un événement déjà traité répond 200 sans effet.
- Événements traités : `checkout.session.completed`, `checkout.session.expired`, `charge.refunded`,
  `charge.dispute.*`, `account.updated`, `payout.failed`. Les autres : 200, ignorés.
- Le traitement est court et transactionnel ; les notifications Discord partent après validation, un échec
  d'envoi ne fait jamais échouer le webhook.

---

## 6. Données

Toutes les heures en `timestamptz` UTC ; montants en centimes `integer` ; identifiants selon la convention du
dépôt.

| Table | Colonnes principales | Remarques |
| --- | --- | --- |
| `coaching_settings` | `commission_bps` (1000), `min_price_cents` (1000), `max_price_cents` (null), `booking_horizon_days` (60), `min_notice_hours` (12), `refund_deadline_hours` (24), `hold_minutes` (30), `parent_hold_hours` (48), `max_upcoming_per_student` (5), `updated_by`, `updated_at` | Une ligne ; chaque modification journalisée |
| `coaches` | `user_id` (unique), `slug`, `status` (`draft`, `pending`, `active`, `suspended`), `display_name`, `tagline`, `bio`, `roles[]`, `languages[]`, `specialties[]`, `location`, `timezone` (IANA, défaut `Europe/Paris`), `buffer_minutes` (0), `photo_url`, `banner_url`, `siret`, `discord_private`, `visio_url`, `member_badge` (bool), `stripe_account_id`, `charges_enabled`, `payouts_enabled`, `details_submitted`, `requirements_due` (json), timestamps | Pas de nom d'exercice. `discord_private` et `visio_url` jamais dans une réponse publique |
| `coach_references` | `coach_id`, `team_or_org`, `role`, `period`, `result`, `url`, `verified_by`, `verified_at` | Modifier une référence remet `verified_*` à null |
| `coach_method_steps` | `coach_id`, `position`, `title`, `body` | |
| `coach_offers` | `coach_id`, `title`, `description`, `duration_minutes` (multiple de 30, 30 à 480), `price_cents`, `session_type` (`individual`, `duo`, `team`, `coach_training`), `max_participants`, `active`, `position` | Plus de séries |
| `coach_weekly_slots` | `coach_id`, `weekday` (0 = lundi), `start_local` (time), `end_local` (time) | Heures locales du coach, multiples de 30 min, entre 06:00 et 24:00 |
| `coach_exceptions` | `coach_id`, `date_local`, `start_local`, `end_local`, `kind` (`closed`, `open`) | `closed` sur une journée entière : `00:00` à `24:00` |
| `bookings` | `coach_id`, `offer_id`, `student_id`, `payer_kind` (`student`, `parent`), `starts_at`, `ends_at`, `blocked_until` (fin + pause), `status`, `hold_expires_at`, `price_cents`, `commission_bps`, `commission_cents`, `coach_net_cents`, `student_note`, `refundable_until`, `checkout_session_id`, `accepted_terms_version`, `accepted_at`, `lol_account_declared`, `no_account_sharing_ack`, `cancelled_by`, `cancel_reason`, `coach_report`, timestamps | Voir 7.1 pour les statuts |
| `booking_participants` | `booking_id`, `user_id` (null), `display_name` | Duo et équipe : un payeur, autres par pseudo |
| `student_profiles` | `user_id`, `birth_date` | Jamais exposée hors du calcul d'âge |
| `parental_consents` | `student_id`, `booking_id`, `parent_email`, `token_hash`, `expires_at`, `accepted_at`, `accepted_ip_hash`, `terms_version`, `valid_until` (12 mois) | Jeton aléatoire 32 octets, seul le hachage SHA-256 est stocké |
| `payments` | `booking_id`, `stripe_account_id`, `payment_intent_id`, `charge_id`, `application_fee_id`, `amount_cents`, `commission_cents`, `status` | |
| `refunds` | `payment_id`, `stripe_refund_id`, `amount_cents`, `commission_refunded_cents`, `reason`, `initiated_by` (`student`, `coach`, `admin`, `system`), `status` | |
| `disputes` | `payment_id`, `stripe_dispute_id`, `amount_cents`, `reason`, `status`, `evidence_due_by` | |
| `stripe_events` | `id` (Stripe, unique), `type`, `account`, `received_at`, `processed_at` | Purge après 12 mois |
| `coaching_audit_log` | `actor_id`, `action`, `entity`, `entity_id`, `before` (json), `after` (json), `at` | Toute action admin et tout remboursement |

Conservation : séances, paiements, remboursements 10 ans ; date de naissance tant que le compte existe ; demande
parentale non acceptée purgée 30 jours après expiration ; preuve d'accord 12 mois après fin de validité ;
`stripe_events` 12 mois.

---

## 7. Agenda et réservation

### 7.1 Statuts d'une séance

| Statut | Bloque le créneau | Entrée | Sortie |
| --- | --- | --- | --- |
| `pending_payment` | oui (hachures) | Élève majeur clique « Payer » | `confirmed`, `expired` |
| `pending_parent` | oui (hachures) | Élève mineur valide sa demande | `pending_payment` (le parent a accepté et ouvert le paiement, garde portée à la fin des 48 h), `expired` |
| `confirmed` | oui (croix rouge) | Paiement vérifié | `completed`, `no_show_student`, `no_show_coach`, `cancelled_*` |
| `completed`, `no_show_student`, `no_show_coach` | oui (passé) | Clôture par le coach (ou admin pour `no_show_coach`) | |
| `cancelled_student`, `cancelled_coach`, `cancelled_admin`, `expired` | non | | |

Pour un mineur, la garde totale est de 48 h depuis la demande ; chaque session Checkout ouverte par le parent dure
30 min et peut être relancée depuis le même lien tant que les 48 h ne sont pas écoulées.

### 7.2 Calcul des créneaux
- Créneaux de départ toutes les 30 min, en heure locale du coach, dans ses plages hebdomadaires plus les
  exceptions `open`, moins les exceptions `closed`.
- Un départ est proposé pour l'offre choisie si toute la durée de l'offre plus `buffer_minutes` tient dans une
  plage ouverte et ne chevauche aucune séance bloquante (`starts_at` à `blocked_until`).
- Fenêtre : de `maintenant + min_notice_hours` à `maintenant + booking_horizon_days`.
- Conversion locale vers UTC avec `zoneinfo` sur la date concernée : la semaine type reste à la même heure
  locale lors des changements d'heure. Une heure locale inexistante (passage à l'heure d'été) n'est pas
  proposée ; une heure ambiguë (passage à l'heure d'hiver) prend la première occurrence.
- API publique : `GET /api/coaching/coaches/{slug}/calendar?week=YYYY-MM-DD&offer_id=...` renvoie, pour chaque
  cellule de 30 min (en UTC, le front affiche dans le fuseau du navigateur), un état parmi `free`, `booked`,
  `holding`, `closed`, `mine`, et la liste des départs possibles pour l'offre. Jamais d'identité.

### 7.3 Réservation (transaction unique)
1. Vérifier : public ou bêta ; élève connecté ; pas le coach lui-même ; coach `active`, `charges_enabled`, SIRET
   renseigné ; offre active ; prix dans les bornes ; départ valide selon 7.2.
2. Verrouiller la ligne du coach (`SELECT ... FOR UPDATE`), revérifier l'absence de chevauchement chez le coach,
   le non-chevauchement chez l'élève et le maximum de séances à venir.
3. Date de naissance : si absente, la demander (refus si moins de 13 ans). Mineur sans accord valide :
   `pending_parent` (7.4). Sinon `pending_payment`.
4. Cases obligatoires (texte versionné, horodaté) : CGV ; pas de partage de compte ni de boost ; compte LoL actif
   (déclaration) ; demande d'exécution de la prestation à la date choisie et information sur le droit de
   rétractation (libellé définitif fourni par le juriste, section 15, L3) ; si la séance commence dans moins de
   `refund_deadline_hours` : « Je comprends que cette séance n'est pas remboursable ».
5. Calculer les montants (5.3), créer la séance, valider la transaction, puis créer la session Checkout (5.4).
   Si Stripe échoue : séance `expired`, message d'erreur.
6. Créneau pris entre-temps : 409, le front affiche un message et recharge le calendrier.

### 7.4 Mineurs
- Âge calculé à la date de la séance. 13 à 17 ans : accord parental requis, valable 12 mois pour le compte.
- L'élève saisit l'e-mail du représentant. Un e-mail part avec un lien `/coaching/accord/<jeton>` (expire à la fin
  des 48 h). La page montre coach, offre, date, prix, politique d'annulation, CGV ; l'accord exige un clic
  explicite (jamais à l'ouverture du lien) ; le représentant paie ensuite (session Checkout, `payer_kind=parent`).
- Accord donné : `valid_until = maintenant + 12 mois` ; les réservations suivantes du même élève pendant cette
  période restent payées par le représentant via un nouvel e-mail (payeur toujours le représentant).
- Séance d'un mineur : le coach doit utiliser un canal traçable (rappel dans la confirmation et la charte).

### 7.5 Annulation et absence

| Cas | Remboursement | Effet |
| --- | --- | --- |
| Élève annule au moins 24 h avant | Total, automatique | `cancelled_student`, créneau libre, coach prévenu |
| Élève annule moins de 24 h avant | Aucun (message explicite avant confirmation) | `cancelled_student`, créneau libre |
| Coach annule | Total, automatique | `cancelled_coach`, élève prévenu, compteur d'annulations visible par l'admin |
| Admin annule | Total ou partiel, motif obligatoire | `cancelled_admin`, journal d'audit |
| Élève absent (déclaré par le coach après l'heure de début) | Aucun | `no_show_student` |
| Coach absent (signalé par l'élève, validé par l'admin) | Total | `no_show_coach` |

`refundable_until = starts_at - refund_deadline_hours`, figé à la réservation. Le coach ne peut pas supprimer une
plage hebdomadaire ni fermer une période qui couvre une séance `confirmed` : il doit annuler la séance d'abord.

---

## 8. Interface

### 8.1 Profil coach (ordinateur)
```
+----------------------------------------------------------------------------+
| [photo]  NOM DU COACH                       Badges                          |
+--------------------------------------------+-------------------------------+
| FICHE (50 %)                               | RÉSERVER (50 %, collée)       |
| Présentation                               | 1. Offre (liste radio)        |
| Faits 2 x 2 : postes | langues             | 2. Calendrier < sem. > [auj.] |
|              spécialités | localisation    |    grille 30 min, légende     |
| Parcours (références vérifiées)            | 3. Récapitulatif, cases,      |
| Méthode (étapes) ; offres                  |    [ Payer 25 € ]             |
+--------------------------------------------+-------------------------------+
```
États des cellules : libre (fond clair, bordure encre), réservé (gris + **croix rouge**), en cours de
réservation (hachures), fermé (neutre), ma séance (rouge plein). Légende toujours visible. Survol d'un départ
libre : toute la durée de l'offre en surbrillance. L'état n'est jamais porté par la couleur seule (motif +
libellé accessible).

### 8.2 Mobile (dès 360 px)
Colonne unique : en-tête, offres, calendrier en **vue jour** avec défilement horizontal des jours, légende,
récapitulatif ; bouton « Réserver » accroché en bas. Pas de défilement horizontal de la page.

### 8.3 Espace coach
Onglets : Séances, Calendrier, Offres, Profil, Paiements, Statistiques. Bandeau d'état (brouillon, en attente,
actif, suspendu) avec ce qui manque (SIRET, Stripe, profil).

**Grille d'édition (priorité ergonomie)** : semaine lundi à dimanche, 06:00 à 24:00, cellules de 30 min.
Cliquer-glisser pour ouvrir, cliquer-glisser sur une zone ouverte pour fermer ; « copier ce jour vers... » ;
« tout effacer » ; enregistrement explicite avec résumé des changements ; les séances confirmées apparaissent
verrouillées sur la grille. Onglet Exceptions : fermer une période (du ... au ...) ou ouvrir un créneau à une date.
Aperçu « vue élève » de la semaine.

**Offres** : en saisissant le prix, affichage immédiat « L'élève paie 25,00 € · commission du Cercle 2,50 € ·
tu reçois 22,50 € (frais Stripe pris en charge par le Cercle) ».

**Paiements** : état Stripe, bouton « Configurer mes paiements » (lien d'inscription), bouton « Ouvrir mon
tableau de bord Stripe », liste des séances payées et remboursées.

**Statistiques** : nombre de séances, revenus bruts et nets par mois, issus de nos données.

### 8.4 Administration
Coachs (créer : utilisateur existant + slug + e-mail ; statut ; badge ; vérification des références) ;
Réglages (5.3, 6) ; Séances (filtres, annulation) ; Paiements (liste, remboursement total ou partiel avec motif,
litiges) ; Bêta (attribuer, retirer `coaching_beta`) ; Export CSV des revenus par coach et par période (montant
brut, commission, nombre de transactions par trimestre : base DAC7) ; Journal d'audit ; Indicateurs (séances,
chiffre d'affaires, commission, taux d'annulation).

### 8.5 États à concevoir partout
Chargement (squelettes), vide, erreur réseau, créneau pris pendant la sélection, paiement annulé, paiement en
attente de confirmation, coach non prêt à encaisser, coach suspendu, coaching non public (404).

### 8.6 Langue et ton
Pages publiques en français et anglais (mécanisme i18n existant du site s'il y en a un, sinon français seul et
le signaler) ; espace coach et admin en français. Tutoiement ; vocabulaire « coach », « séance », « réserver ».

---

## 9. Notifications

- MP Discord (mécanisme existant) à l'élève et au coach : confirmation (avec Discord ou lien de visio du coach et
  `.ics`), annulation, remboursement. Échec d'envoi : journalisé, jamais bloquant.
- Rappels 24 h et 1 h avant une séance `confirmed`, tâche périodique, sans doublon (horodatage d'envoi stocké),
  pas de rappel 24 h si la réservation a été faite moins de 24 h avant.
- E-mails au représentant légal : demande d'accord, confirmation de paiement.
- Alertes admin dans le salon `DISCORD_COACHING_ALERTS_CHANNEL_ID` : litige, `payout.failed`, compte coach dont
  `charges_enabled` passe à faux, remboursement automatique après course (5.6), annulations répétées d'un coach.

---

## 10. Sécurité et RGPD

- Chaque route vérifie authentification, rôle et propriété (profil, séance, demande parentale).
- Limitation de débit : création de réservation, endpoint d'accord parental, webhook.
- Réponses publiques : jamais `discord_private`, `visio_url`, `siret` complet, `stripe_account_id`, identité des
  réservants, date de naissance.
- Purges automatiques (section 6) dans la tâche périodique quotidienne.
- `LEGAL_VERSION` et `TERMS_VERSION` incrémentés ; registre des traitements dans `docs/legal.md` complété
  (séances, paiements, mineurs, accord parental, sous-traitant Stripe).
- Images téléversées : types et taille contrôlés, mécanisme de stockage existant du site.

---

## 11. Tests automatisés (obligatoires)

Faux transport `httpx.MockTransport` pour Stripe ; aucun appel réseau réel dans les tests.
- Montants : `compute_amounts` (arrondis, plancher, taux modifié après réservation).
- Créneaux : semaine type, exceptions, pause, horizon, préavis, changement d'heure (mars et octobre), heure
  inexistante.
- Concurrence : deux réservations simultanées du même créneau, une seule réussit.
- Règles élève : chevauchement, maximum à venir, auto-réservation du coach, moins de 13 ans.
- Paiement : création de session (paramètres exacts dont `application_fee_amount` et `Stripe-Account`),
  confirmation par webhook, par relecture, double webhook, signature invalide, expiration, paiement après
  expiration.
- Remboursements : élève à plus et moins de 24 h, coach, admin partiel (`refund_application_fee=true`).
- Mineurs : accord explicite requis, expiration 48 h, purge 30 jours, relance du paiement.
- Visibilité : `COACHING_PUBLIC=false` (404, plan du site), rôle bêta.
- Droits : coach sur la séance d'un autre, élève sur la séance d'un autre, champs privés absents des réponses.

---

## 12. Recette (par Erwann, mode test Stripe)

| Réf. | Scénario | Attendu |
| --- | --- | --- |
| CA-01 | Ouvrir `/coaching` (public ou bêta) | Coachs actifs et réservables, ordre alphabétique, prix, prochain créneau |
| CA-02 | Ouvrir un profil | Fiche et calendrier côte à côte, faits 2 x 2 |
| CA-03 | Calendrier | États et légende visibles |
| CA-04 | Clic sur un créneau sans connexion | Connexion puis retour sur le même créneau |
| CA-05 | Élève majeur paie (`4242 4242 4242 4242`) | `confirmed`, créneau barré pour les autres, MP Discord, coordonnées et `.ics` affichés |
| CA-06 | Deuxième élève pendant la garde | Créneau hachuré, non cliquable |
| CA-07 | Abandon du paiement | Après 30 min, créneau libre, session expirée |
| CA-08 | Carte refusée | Message clair, séance non confirmée, créneau libéré à l'expiration |
| CA-09 | Annulation à plus de 24 h | Remboursement total ; dans Stripe, commission rendue au coach |
| CA-10 | Annulation à moins de 24 h | Aucun remboursement, message explicite |
| CA-11 | Le coach annule | Remboursement total automatique, élève prévenu |
| CA-12 | Élève de 15 ans | Date de naissance, e-mail du représentant, créneau hachuré 48 h |
| CA-13 | Le représentant accepte et paie | Séance confirmée, payeur = parent |
| CA-14 | Élève de 12 ans | Refus avec message |
| CA-15 | Inscription Stripe du coach | Redirection, retour, état « prêt à encaisser » ; dans Stripe, compte avec frais payés par la plateforme |
| CA-16 | Coach non prêt | Profil non réservable, message clair |
| CA-17 | Le coach peint une plage | Visible côté élève dans le fuseau de l'élève |
| CA-18 | Le coach ferme une période | Aucun créneau sur la période |
| CA-19 | Le coach change son prix | Séances existantes inchangées |
| CA-20 | L'admin change la commission | Séances existantes inchangées |
| CA-21 | Remboursement partiel admin | Enregistré, visible élève et coach, commission rendue au prorata |
| CA-22 | Webhook rejoué | Un seul effet |
| CA-23 | Signature invalide | 400, rien modifié, trace |
| CA-24 | Webhook coupé, retour de Stripe | Séance confirmée par relecture |
| CA-25 | Changement d'heure | Plages à la même heure locale |
| CA-26 | Deux séances qui se chevauchent pour un élève | Refus |
| CA-27 | Le coach réserve chez lui | Refus |
| CA-28 | Coordonnées du coach | Invisibles avant paiement, visibles après |
| CA-29 | Mobile 360 px | Vue jour, légende, bouton accessibles, pas de défilement horizontal |
| CA-30 | Clavier seul | Offre, créneau, paiement sans souris |
| CA-31 | Plan du site | Coachs actifs seulement, et seulement si public |
| CA-32 | Journal d'audit | Création, statut, réglage, remboursement présents |
| CA-33 | `COACHING_PUBLIC=false`, sans rôle bêta | 404, rien dans la navigation |
| CA-34 | Réservation à 20 h de la séance | Case « non remboursable » obligatoire |
| CA-35 | Paiement de 25 € | Séance : commission 250, net coach 2250 ; Stripe : frais débités de la plateforme |
| CA-36 | Litige de test | Alerte Discord, litige visible dans l'admin |

---

## 13. Jalons et PR

Chaque jalon : tests verts, lint propre, commit.

| PR | Jalon | Contenu | Terminé quand |
| --- | --- | --- | --- |
| 1 | J1 | Lecture du dépôt (2.1), schéma et migrations, réglages, `COACHING_PUBLIC`, rôles | Tests du schéma, CA-33 |
| 1 | J2 | Client Stripe `httpx`, comptes connectés (5.2), webhook (5.9) | CA-15, CA-16, CA-22, CA-23 (API) |
| 1 | J3 | Agenda, calendrier, réservation, verrou | CA-03, 06, 17, 18, 25, 26, 27 (API) |
| 1 | J4 | Checkout, confirmation, expiration, annulations, remboursements | CA-05, 07 à 11, 21, 24, 34, 35 |
| 1 | J5 | Frontend : liste, profil 50/50, calendrier, récapitulatif, mes séances ; espace coach (grille, offres, paiements) | CA-01 à 05, 17, 29, 30 en interface |
| 2 | J6 | Mineurs | CA-12 à 14 |
| 3 | J7 | Administration complète, export, audit, indicateurs, alertes | CA-19, 20, 32, 36 |
| 3 | J8 | Textes légaux (premiers jets marqués « à valider par un juriste »), plan du site, docs (`docs/coaching.md`, `docs/legal.md`, procédure de passage en production) | CA-31 |
| 3 | J9 | Recette complète, correctifs | Tous les CA validés par Erwann |

Le coach de test (données de son site public, avec son accord) est inséré par l'admin depuis l'interface après
la PR 1, pas par une migration.

**Livrables** : code, tests, documentation, 3 PR, liste des variables de production, procédure de passage en
production Stripe (compte d'Antoine : activation Connect, profil de plateforme, webhook de production, clés).

---

## 14. Risques acceptés

| Risque | Mesure |
| --- | --- |
| Marge faible : les frais Stripe et Connect sont pris sur les 10 % (environ 1,87 € gardés sur une séance à 25 €, 0,60 € à 10 €, avant frais Connect mensuels) | Taux et plancher réglables ; indicateur dans l'admin |
| Chaque remboursement coûte à la structure les frais du paiement initial | Choix assumé ; taux d'annulation suivi |
| Litiges bancaires toujours possibles ; pertes non recouvrables et frais de litige à la charge de la structure | CGV, cases horodatées, preuves de séance, versements hebdomadaires, charte |
| Remboursement après versement au coach : solde négatif, récupéré sur ses encaissements suivants, sinon couvert par la structure | Alerte admin |
| Changement d'entité (EI vers structure) : nouveau compte Stripe, réinscription des coachs | Procédure documentée |

---

## 15. Points légaux à traiter par Antoine (n'empêchent pas le développement)

Bloquent `COACHING_PUBLIC=true` : L1, L2, L5. Les autres avant ou peu après l'ouverture.

| Réf. | Sujet | Action |
| --- | --- | --- |
| L1 | Médiateur de la consommation : obligatoire pour tout professionnel vendant à des particuliers (art. L612-1 C. conso), sans seuil. Le coach étant le vendeur, chaque coach doit en avoir un ; préciser le cas de l'EI (intermédiaire) | Adhésion de l'EI si requise ; obligation inscrite dans la charte ; coordonnées sur le site et dans les CGV |
| L2 | Droit de rétractation : la règle « rien à moins de 24 h » suppose que le coaching relève de l'exception « activités de loisirs à date déterminée » (art. L221-28 12°) ; sinon, annulation possible dans les 14 jours avant la séance | Qualification par un juriste ; libellés définitifs des cases |
| L3 | Obligations d'information d'une plateforme en ligne (qualité de vendeur des coachs, commission, classement) | Page « Comment fonctionne le coaching », CGU |
| L4 | TVA de l'EI (franchise ?) et facturation de la commission aux coachs | Comptable |
| L5 | Approbation Riot : coaching payant déclaré dans la demande de clé de production | Statut de la demande |
| L6 | DAC7 : l'EI déclare chaque année les revenus des coachs (Stripe aide à collecter, ne déclare pas) | Comptable, avec l'export du site |
| L7 | Parcours des mineurs (contrat et paiement par le représentant) | Juriste |
| L8 | Assurance RC pro de l'EI | Courtier |
| L9 | Compte Stripe de production : activité déclarée, identité et IBAN d'Antoine | À l'ouverture |

---

## Annexe A. Variables d'environnement

Fichier `.env.example` livré avec ce document. Clés de test : tableau de bord Stripe en mode test, Développeurs >
Clés API. Activer Connect et remplir le profil de plateforme en mode test avant J2.

En local, la Stripe CLI fournit le secret du webhook Connect :
```
stripe listen --forward-connect-to localhost:8000/api/coaching/stripe/webhook
```
