# Coaching avec Stripe - dossier de référence et questionnaire

Ce document sert de base pour écrire le **cahier des charges final** du coaching payant. Il explique tout ce
qu'il faut savoir (produit, Stripe Connect, agenda, légal, données, interface, exploitation), puis pose
**toutes les questions qui doivent être tranchées** avant de coder. Chaque question a une recommandation ;
il suffit d'écrire la réponse à la ligne `Réponse :`.

Une fois le questionnaire rempli, le développement complet (backend, frontend, paiement, textes légaux,
tests) se fait en **une seule passe**, sans retouche d'architecture en cours de route.

- [0. Mode d'emploi](#0-mode-demploi)
- [1. Résumé](#1-résumé)
- [2. État actuel du code](#2-état-actuel-du-code)
- [3. Vision produit et périmètre](#3-vision-produit-et-périmètre)
- [4. Parcours détaillés](#4-parcours-détaillés)
- [5. Stripe Connect expliqué](#5-stripe-connect-expliqué)
- [6. Agenda et disponibilités](#6-agenda-et-disponibilités)
- [7. Offres, prix et participants](#7-offres-prix-et-participants)
- [8. Fiche d'un coach](#8-fiche-dun-coach)
- [9. Modèle de données cible](#9-modèle-de-données-cible)
- [10. API cible](#10-api-cible)
- [11. Interface](#11-interface)
- [12. Notifications](#12-notifications)
- [13. Légal, fiscal et conformité](#13-légal-fiscal-et-conformité)
- [14. Sécurité et anti-abus](#14-sécurité-et-anti-abus)
- [15. Qualité, tests et exploitation](#15-qualité-tests-et-exploitation)
- [16. Mise en production](#16-mise-en-production)
- [17. Risques](#17-risques)
- [18. Questionnaire](#18-questionnaire)
- [19. Glossaire](#19-glossaire)
- [Annexe A. Premier coach de test](#annexe-a-premier-coach-de-test)
- [Annexe B. Sources](#annexe-b-sources)

---

## 0. Mode d'emploi

1. Lire les sections 1 à 17 (le contexte). Les sections 5 (Stripe) et 13 (légal) sont les plus importantes.
2. Remplir la section **18. Questionnaire**. Chaque question propose une recommandation : écrire « ok » suffit si
   elle convient. Les questions marquées **[BLOQUANT]** empêchent de commencer ; les autres ont une valeur par
   défaut raisonnable.
3. Quand c'est rempli, l'étape suivante est : (a) je réécris `docs/coaching.md` en cahier des charges définitif
   à partir de vos réponses, (b) vous le relisez, (c) je développe tout d'un bloc.
4. Ce dossier est en français, comme le reste du projet. Les noms techniques (Stripe, tables, routes) restent
   en anglais.

**Ce que j'ai vérifié et ce que je n'ai pas pu vérifier.** Les faits sur Stripe viennent de sa documentation
officielle, lue pour ce dossier (liens en annexe B). Les **tarifs** (frais par paiement, par compte actif, par
virement) sont donnés **à titre indicatif** : les pages que j'ai trouvées sont de dates et de pays variés. Ils
sont à confirmer dans votre tableau de bord Stripe France avant tout engagement. Les points juridiques et
fiscaux sont une aide à la décision, **pas un avis** : ils sont à faire valider par un juriste et un comptable.

---

## 1. Résumé

**Quoi.** Une place de marché de coaching League of Legends intégrée au site du Cercle. Des coachs indépendants
affichent leur profil, leurs offres et leur calendrier ; des joueurs connectés réservent un créneau et paient en
ligne ; Le Cercle prélève une commission sur chaque séance.

**Pourquoi Stripe Connect.** Il est interdit à la structure de détenir l'argent des clients (service de paiement
réglementé). Stripe Connect permet d'encaisser, de répartir automatiquement la commission, de verser le reste au
coach et de vérifier son identité, sans que l'argent passe par un compte du Cercle.

**Les cinq décisions qui structurent tout** (détail en section 18) :

| # | Décision | Pourquoi elle pèse |
| --- | --- | --- |
| 1 | Type de compte Stripe des coachs (Express ou Standard) | Qui gère l'inscription, qui porte les pertes (remboursements, litiges) |
| 2 | Type de paiement (direct ou depuis la plateforme) | **Qui est le vendeur** : TVA, reçu, litiges, relevé bancaire de l'élève |
| 3 | Entité qui détient le compte Stripe de la plateforme | EI d'Antoine aujourd'hui : changer d'entité plus tard oblige à refaire l'inscription de tous les coachs |
| 4 | Politique d'annulation et de remboursement | Détermine le code des remboursements et les CGV |
| 5 | Modèle de l'agenda (semaine type répétée ou créneaux ouverts à la main) | Détermine le modèle de données, l'éditeur du coach et l'affichage de l'élève |

**Ce qui est déjà acquis** (décidé avec vous) : séances **payantes dès le lancement**, prix **fixé par chaque
coach**, commission **réglable depuis l'administration** (10 % par défaut), Stripe Connect, accord d'un
représentant légal pour les moins de 18 ans, indépendants avec SIRET au départ, calendrier visible en semaine
avec créneaux pris barrés d'une croix rouge et légende.

**Ce qui bloque l'ouverture au public**, indépendamment du code : approbation du produit par Riot Games (clé de
production), médiateur de la consommation, validation des textes légaux, compte Stripe actif.

---

## 2. État actuel du code

Branche `feature/coaching` (non fusionnée dans `main`). Une première version existe. Elle a été écrite **avant**
la décision « payant dès le lancement » et contient des choix non demandés (séances gratuites, bandeau « test »,
champ « exercé sous le nom »). La section 10 du cahier `docs/coaching.md` dit précisément quoi garder, modifier
ou supprimer.

### 2.1 Ce qui existe

| Couche | Fichiers | Contenu |
| --- | --- | --- |
| Schéma | `backend/app/db/schema.py` | Tables `coaching_settings`, `coaches`, `coach_references`, `coach_offers`, `coach_availability_rules`, `coach_availability_exceptions`, `guardian_authorizations`, `bookings`, `booking_participants`, `session_notes` ; colonne `users.birth_date` |
| Calcul des créneaux | `app/services/coaching_slots.py` | Fonctions pures : fusion et soustraction d'intervalles, semaine type lue dans le fuseau du coach (heure d'été gérée), séries, commission arrondie, âge |
| Logique métier | `app/services/coaching.py`, `coaching_bookings.py` | Réglages, profils, offres, disponibilités, créneaux, réservation (verrou sur le coach), mineurs, annulation, actions du coach, tâche de fond (expiration, clôture, rappels) |
| Notifications | `app/services/coaching_notifications.py` | E-mail au représentant légal, messages privés Discord |
| API | `app/api/coaching.py` | Public, élève, espace coach, administration, avec droits (`coaching`) et journal d'audit |
| Frontend | `pages/Coaching*.tsx`, `CoachSpace.tsx`, `admin/AdminCoaching.tsx`, `components/coaching/*`, `data/coaching.ts`, `i18n/coaching.ts`, `styles/coaching.css` | Liste, profil, panneau de réservation, mes séances, espace coach, administration |
| Légal | `frontend/src/legal/coaching.ts` | Ajouts aux CGU et à la politique de confidentialité |
| Tests | `tests/test_api_coaching.py`, `tests/test_coaching_slots.py` | 28 tests (créneaux, concurrence, mineurs, commission, tâche de fond) |

### 2.2 Ce qui est sain et sera conservé
Le calcul des créneaux, le verrou anti-double réservation, le parcours du représentant légal, les messages
Discord, la tâche de fond, les droits d'administration et le journal d'audit.

### 2.3 Ce qui sera refait
- L'**agenda** : l'éditeur du coach (aujourd'hui une liste de plages) devient une grille semaine ; l'élève voit la
  même grille avec légende (libre, réservé barré d'une croix rouge, fermé).
- Le **paiement** : n'existe pas encore. Toute la couche Stripe est à construire.
- Les **offres** : le prix devient obligatoire, le type de séance (individuel, duo, équipe) remplace le champ
  « format », les séries sont probablement retirées.
- Le **profil public** : mise en page (calendrier sur la moitié droite de l'écran, faits en grille 2 x 2),
  suppression de « exercé sous le nom ».

### 2.4 Contraintes du projet qui s'appliquent (`CLAUDE.md`)
- Aucune nouvelle **dépendance** sans confirmation. Le paiement est prévu **sans le SDK Stripe**, par l'API REST
  avec `httpx` (déjà présent). Le flux de paiement a été explicitement demandé.
- Pas de worker externe (Celery, Redis) : les tâches de fond restent dans le `lifespan` FastAPI.
- Aucun secret en clair dans le dépôt : clés Stripe dans `.env` uniquement.
- Toute nouvelle collecte de données met à jour les textes légaux et `LEGAL_VERSION` / `TERMS_VERSION`.
- Palette de la DA dans `theme.css`, aucune couleur en dur ailleurs.
- Jamais de tiret cadratin, commits en Conventional Commits, auteur Erwann Lesech seul.

---

## 3. Vision produit et périmètre

### 3.1 Principes
1. **Payant dès le premier jour**, au prix de chaque coach. Pas d'offre gratuite.
2. **Tout se passe sur la plateforme** : réservation, paiement, lien de visio. Pas d'e-mail ni de Discord de
   coach publics (sinon la commission est contournée).
3. **Le Cercle ne détient jamais les fonds.**
4. **Rien d'inventé** : un profil n'affiche que ce que le coach a renseigné ; « vérifié » seulement après contrôle.
5. **Un agenda lisible d'un coup d'œil.**
6. **Simple à exploiter** : une petite équipe doit pouvoir tout gérer depuis l'administration.

### 3.2 Dans le périmètre du lancement
- Fiche coach publique complète (parcours, méthode, offres, faits).
- Offres à prix libre : individuel, duo, équipe, formation de coach (à confirmer, Q30).
- Calendrier semaine côté coach (édition) et côté élève (réservation), avec créneaux pris barrés.
- Paiement par carte via Stripe Checkout, commission automatique, versement au coach.
- Annulation et remboursement selon une politique fixée.
- Élèves mineurs avec accord parental.
- Notifications Discord (et e-mail pour les parents).
- Administration : coachs, références, réglages, séances, remboursements.
- Textes légaux (CGV, rétractation, confidentialité) et mentions de transparence.

### 3.3 Hors périmètre du lancement (proposé)
Avis et notes, packs et abonnements, séances de groupe ouvertes (cours collectifs à plusieurs réservants),
messagerie interne, synchronisation Google Calendar, application mobile, multi-devises, codes promo, programme de
parrainage, quiz « trouver mon coach ».

### 3.4 Indicateurs de réussite (à fixer, Q73)
Nombre de coachs actifs, séances réservées par semaine, taux de paiement abouti, taux d'annulation, panier
moyen, litiges bancaires (cible : zéro).

---

## 4. Parcours détaillés

### 4.1 Élève majeur
1. Ouvre `/coaching`, filtre (poste, langue, disponibilité) ou ouvre directement un profil.
2. Sur le profil, **choisit une offre** (durée et prix affichés) puis **clique un créneau libre** dans le
   calendrier. Le créneau se met en surbrillance sur toute la durée de l'offre.
3. Si non connecté : connexion Discord (retour sur la même page, créneau conservé).
4. **Récapitulatif** : coach, offre, date et heure dans son fuseau, prix TTC, engagement « le coach ne joue
   jamais sur mon compte », **renonciation au droit de rétractation** (cases à cocher), acceptation des CGV.
5. **Paiement** sur la page Stripe Checkout (carte, Apple Pay, Google Pay).
6. Retour sur le site : confirmation, ajout à l'agenda (`.ics`), lien de visio, message privé Discord.
7. Rappels 24 h et 1 h avant. Annulation possible depuis « Mes séances » selon la politique.
8. Après la séance : compte rendu du coach (s'il le partage).

Pendant le paiement le créneau est **gardé** pour l'élève (il apparaît « en cours de réservation » aux autres).
S'il ne paie pas, le créneau redevient libre.

### 4.2 Élève mineur (13 à 17 ans)
1. Mêmes étapes jusqu'au récapitulatif. À la première réservation : date de naissance, puis nom et e-mail d'un
   représentant légal.
2. Le créneau est gardé 48 h. Le représentant reçoit un e-mail avec un lien personnel.
3. Il donne son accord (clic explicite). **Selon la décision Q50**, c'est lui qui **paie** par un lien Stripe
   Checkout, ou l'élève paie ensuite avec sa propre carte.
4. L'accord vaut 12 mois pour les séances suivantes ; les paiements suivants se font sans nouvel e-mail
   (selon Q50).
5. Une demande restée sans réponse expire ; le créneau est libéré ; les données de la demande sont effacées
   30 jours après.

### 4.3 Coach : inscription
1. Un administrateur crée le profil à partir de l'identifiant Discord du coach (ou le coach postule, Q39).
2. Le coach remplit son profil, ses offres et son calendrier.
3. Il **ouvre son compte Stripe** : bouton « Configurer mes paiements » > redirection vers l'inscription hébergée
   par Stripe (identité, coordonnées bancaires) > retour sur le site. L'état est suivi (`charges_enabled`,
   `payouts_enabled`).
4. Il **soumet** son profil. Un administrateur vérifie (références, SIRET) et passe le profil à « actif ».
5. Le profil n'est visible et réservable que s'il est **actif et prêt à encaisser**.

### 4.4 Coach : au quotidien
- Voit ses séances (à venir, passées), son calendrier avec les créneaux pris.
- Modifie ses disponibilités (semaine type, congés, créneaux ajoutés).
- Reçoit un message Discord à chaque réservation.
- Confirme ou refuse (si la validation manuelle est retenue, Q24).
- Après la séance : la marque terminée, ou « élève absent » ; écrit un compte rendu et des devoirs.
- Consulte ses revenus et ses versements (tableau de bord Stripe Express par lien sécurisé).

### 4.5 Administrateur
Crée et valide les coachs, vérifie leurs références, règle les paramètres (commission, délais, prix min/max),
consulte toutes les séances, annule et rembourse une séance, suspend un coach, répond aux litiges bancaires.
Chaque action est journalisée.

### 4.6 États d'une séance

```
                      (mineur)                (validation manuelle)
 créneau choisi --> awaiting_guardian --> awaiting_payment --> pending_coach --> confirmed --> completed
                          |                     |                  |               |  \
                          v                     v                  v               v   `--> no_show
                      expired/cancelled     expired/cancelled   declined        cancelled (+ remboursement)
```

- `awaiting_guardian` : en attente de l'accord du représentant légal (mineur seulement).
- `awaiting_payment` : créneau gardé, session de paiement ouverte.
- `pending_coach` : payée (ou autorisée), en attente de l'acceptation du coach (seulement si Q24 = manuelle).
- `confirmed` : payée et acceptée ; le lien de visio est donné.
- `completed` / `no_show` : après la séance.
- `cancelled` : avant la séance, avec ou sans remboursement.

---

## 5. Stripe Connect expliqué

Cette section est volontairement détaillée : les choix Stripe déterminent le droit, la fiscalité et le code.

### 5.1 Les acteurs
- **La plateforme** : Le Cercle (aujourd'hui l'EI d'Antoine). Elle possède le compte Stripe principal, les clés
  d'API et la configuration Connect.
- **Les comptes connectés** : un compte Stripe par coach, rattaché à la plateforme.
- **Le client** : l'élève (ou son représentant légal) qui paie par carte.

### 5.2 Types de comptes connectés

| Type | Qui s'inscrit et comment | Tableau de bord du coach | Qui porte les pertes (litiges, remboursements en négatif) | Types de paiement permis |
| --- | --- | --- | --- | --- |
| **Standard** | Le coach a un compte Stripe complet à son nom | Tableau de bord Stripe complet | Le coach pour les paiements directs, la plateforme pour les paiements indirects | Directs |
| **Express** | Inscription hébergée par Stripe, lancée depuis notre site | Tableau de bord Express simplifié | **La plateforme**, d'après le tableau de responsabilité de Stripe | Directs, depuis la plateforme (destination), séparés |
| **Custom** | Nous construisons tout le parcours | Aucun (nous le fournissons) | La plateforme | Tous |

Remarques :
- Le type **ne peut pas être modifié** après la création d'un compte.
- Express et Custom entraînent des frais supplémentaires pour la plateforme.
- Stripe recommande désormais de décrire les comptes par leurs **propriétés de contrôleur**
  (`controller[...]`) plutôt que par type ; le choix d'un type reste possible. Le détail se règle au
  développement, il ne change pas la décision de fond.
- **Correction d'un point de mon message précédent** : j'ai écrit que la charge directe évite à la structure de
  subir les litiges. C'est **exact avec des comptes Standard, inexact avec des comptes Express** : avec Express,
  Stripe fait porter les pertes à la plateforme quel que soit le type de paiement. Le risque est limité (petits
  montants, annulations encadrées par la politique), mais il est réel.

**Recommandation** : **Express**. L'inscription hébergée par Stripe est bien plus simple pour des coachs non
techniques, et nous gardons la main sur les remboursements. Le coût : la plateforme est le dernier recours en
cas de solde négatif ou de litige perdu (voir 5.8).

### 5.3 Types de paiement (qui est le vendeur ?)

| | **Direct** (sur le compte du coach) | **Depuis la plateforme (destination)** |
| --- | --- | --- |
| Où le paiement est créé | Sur le compte connecté du coach | Sur le compte de la plateforme, puis transfert au coach |
| **Vendeur vis-à-vis de l'élève** | **Le coach** (reçu, relevé bancaire à son nom) | **Le Cercle** (sauf `on_behalf_of`) |
| Commission du Cercle | `application_fee_amount`, prélevée sur le paiement du coach | `application_fee_amount`, conservée par la plateforme |
| Remboursements et litiges | Débités du solde du **coach** (mais voir 5.2 pour Express) | Débités du solde de la **plateforme** |
| Frais Stripe | Payés par le coach ou par la plateforme (réglable) | Déduits de la part de la plateforme |
| TVA | Le coach facture sa prestation ; le Cercle facture sa commission au coach | Le Cercle encaisse tout et reverse au coach : **TVA sur le prix entier**, sauf mandat de facturation |
| Adapté à | Plateformes de type SaaS, marketplaces où le prestataire est le vendeur | Marketplaces où la plateforme est le vendeur (Airbnb, Lyft) |

**Recommandation** : **paiement direct**. Le coach est le vendeur de sa propre prestation, ce qui correspond au
statut d'indépendant, simplifie la TVA de la structure (uniquement sur la commission) et évite que le Cercle
apparaisse comme vendeur du coaching. Cela suppose la validation du comptable (Q10).

Le paramètre `on_behalf_of` (paiement depuis la plateforme) permet de faire du compte connecté l'« entreprise de
référence » : règlement dans son pays, son libellé de relevé, sa structure de frais. Il n'est utile que si l'on
choisit le paiement depuis la plateforme.

### 5.4 Comment l'argent circule (paiement direct, exemple chiffré)

Exemple : séance à **25,00 €**, commission **10 %**, carte européenne standard.

| Ligne | Montant | Remarque |
| --- | --- | --- |
| Prix payé par l'élève | 25,00 € | affiché TTC |
| Commission du Cercle (`application_fee_amount`) | 2,50 € | 10 % du prix, copiée sur la séance |
| Frais Stripe (indicatif : 1,5 % + 0,25 €) | environ 0,63 € | selon le choix Q6 : payés par le coach ou par la plateforme |
| **Reste au coach (frais à sa charge)** | **environ 21,87 €** | 25,00 - 2,50 - 0,63 |
| Reste au coach (frais à la charge de la plateforme) | 22,50 € | la plateforme encaisse 2,50 - 0,63 = 1,87 € |

Autres frais possibles (à confirmer en France) : environ 2 € par mois et par compte connecté actif, et environ
0,25 % + 0,10 € par versement, **si** la plateforme gère la tarification ; l'inscription est gratuite si Stripe
gère la tarification. Les tarifs exacts se lisent dans votre tableau de bord Stripe : ils changent.

**À retenir pour la rentabilité** : sur une séance à 25 €, la commission brute est de 2,50 €. Les frais fixes de
Stripe (0,25 € par paiement) pèsent 10 % du prix à ce niveau. Une commission de 5 % serait quasi nulle après
frais si la plateforme les supporte.

### 5.5 Flux d'inscription d'un coach (Express)

1. **Créer le compte connecté** : `POST /v1/accounts` (pays `FR`, capacités `card_payments` et `transfers`
   demandées). Nous stockons `stripe_account_id` sur le coach.
2. **Générer le lien d'inscription** : `POST /v1/account_links` avec `account`, `type=account_onboarding`,
   `return_url` (page de l'espace coach) et `refresh_url` (régénère un lien si l'ancien a expiré). Chaque lien
   n'est utilisable **qu'une fois** et ne doit jamais être envoyé par e-mail ou SMS : le bouton « Configurer mes
   paiements » en crée un nouveau à chaque clic.
3. Le coach remplit le formulaire hébergé par Stripe (identité, adresse, IBAN) puis revient.
4. **Le retour ne dit rien de fiable** : `return_url` ne transmet aucun état. Nous relisons le compte
   (`GET /v1/accounts/{id}`) et écoutons le webhook `account.updated`.
5. Nous enregistrons `charges_enabled` et `payouts_enabled`. Tant que le coach ne peut pas encaisser, son profil
   n'est pas réservable.
6. Si des informations demandées dépassent leur échéance, Stripe désactive la fonctionnalité : le webhook nous
   le signale, nous masquons les créneaux du coach et le prévenons.
7. **Lien vers le tableau de bord Express** : `POST /v1/accounts/{id}/login_links` pour qu'il consulte ses
   versements.

### 5.6 Flux de paiement d'une séance (paiement direct)

1. L'élève confirme son créneau. Le serveur **vérifie à nouveau** le créneau (verrou sur le coach), crée la
   réservation `awaiting_payment` avec `held_until`.
2. Le serveur crée une **session Checkout** : `POST /v1/checkout/sessions` avec l'en-tête `Stripe-Account:
   <compte du coach>`, `mode=payment`, la ligne de prix (nom de l'offre, montant en centimes, devise `eur`),
   `payment_intent_data[application_fee_amount]`, `metadata[booking_id]`, `success_url`, `cancel_url`,
   `expires_at`. Une clé d'idempotence évite le double paiement si la requête est rejouée.
3. Le navigateur est redirigé vers la page Stripe. **Aucune donnée de carte ne passe par nos serveurs.**
4. **Succès** : Stripe redirige vers notre `success_url` ; en parallèle il envoie l'événement
   `checkout.session.completed`. Nous confirmons de **deux façons** (la première qui arrive suffit, la seconde
   est sans effet, grâce à l'idempotence) :
   - le **webhook** (indispensable en production) ;
   - la **vérification au retour** : le serveur relit la session (`GET /v1/checkout/sessions/{id}`) et confirme
     si elle est payée. C'est ce qui permet de **tester en local sans webhook**.
5. La réservation passe à `confirmed` (ou `pending_coach`), le lien de visio est débloqué, les notifications
   partent.
6. **Abandon ou échec** : la session expire (`checkout.session.expired`) ou la réservation expire chez nous ;
   nous appelons `POST /v1/checkout/sessions/{id}/expire` pour fermer la page Stripe et libérer le créneau.

Détails à retenir :
- La durée d'une session Checkout a un **minimum de 30 minutes** d'après mes informations (à vérifier à
  l'implémentation) : la garde du créneau pendant le paiement sera donc de 30 minutes, ou plus courte si nous
  expirons la session nous-mêmes.
- Les montants sont **en centimes entiers** partout (jamais de flottant).
- Les événements d'un paiement direct arrivent sur un **webhook « Connect »** (« écouter les événements des
  comptes connectés ») et portent l'identifiant du compte connecté.

### 5.7 Paiement en deux temps (autorisation puis capture)

Si le coach doit **accepter** chaque demande (Q24), le paiement peut être seulement **autorisé** à la
réservation (`payment_intent_data[capture_method]=manual`) puis **capturé** quand il accepte, ou annulé s'il
refuse. L'autorisation d'une carte en ligne vaut **7 jours** en général (5 jours pour certaines transactions
Visa initiées par le marchand) ; passé ce délai, les fonds sont relâchés. Des autorisations étendues (jusqu'à
30 jours) existent sous conditions. C'est plus complexe qu'un paiement immédiat suivi d'un remboursement en cas de
refus ; nous recommandons la **confirmation automatique** (Q24), sauf besoin métier.

### 5.8 Remboursements, litiges et soldes négatifs

**Remboursement** (annulation d'une séance) : `POST /v1/refunds` avec l'en-tête du compte connecté et
`refund_application_fee=true` pour rendre aussi la commission. Sans ce paramètre, le coach rembourse l'élève
mais le Cercle garde sa commission. Un remboursement partiel est possible (montant en centimes). Les frais de
traitement de Stripe ne sont en général **pas** restitués lors d'un remboursement (à confirmer).

**Litige bancaire (chargeback)** : l'élève conteste le paiement auprès de sa banque. Événement
`charge.dispute.created`. Le montant contesté et des frais de litige sont débités ; nous avons un délai pour
fournir des preuves (`evidence` : CGV acceptées, rappel de la séance, traces de la visio). Avec des comptes
Express, c'est la plateforme qui répond et qui porte la perte si elle est perdue. **Prévention** : descriptif
clair sur le relevé, CGV acceptées à chaque paiement, case de renonciation à la rétractation, confirmation
écrite de la séance, compte rendu archivé.

**Solde négatif d'un coach** : si un remboursement ou un litige dépasse son solde, il devient négatif. Avec
Express, la plateforme devient responsable. À encadrer par la charte du coach (le coach s'engage à couvrir) et
par un délai de versement (Q8).

### 5.9 Versements au coach
- Par défaut, Stripe verse le solde automatiquement (quotidien, avec un délai initial pour les nouveaux
  comptes). L'échéancier se règle par compte (`settings[payouts][schedule]`). Un versement plus lent (par
  exemple hebdomadaire) laisse une marge pour les remboursements et litiges (Q8).
- Un versement **instantané** existe moyennant des frais (environ 1 %), à réserver, non proposé au lancement.
- Événements utiles : `payout.failed` (coordonnées bancaires invalides), `account.updated`.

### 5.10 Webhooks : liste et règles
| Événement | Usage |
| --- | --- |
| `checkout.session.completed` | Paiement abouti : confirmer la séance |
| `checkout.session.expired` | Session abandonnée : libérer le créneau |
| `charge.refunded` | Remboursement effectué : mettre à jour le paiement |
| `charge.dispute.created` / `charge.dispute.closed` | Litige : alerter l'administration, suivre l'issue |
| `account.updated` | Compte coach : activer ou masquer la réservation, prévenir |
| `account.application.deauthorized` | Le coach s'est déconnecté de la plateforme |
| `payout.failed` | Versement refusé : prévenir le coach |

Règles :
1. **Vérifier la signature** (`Stripe-Signature`, secret propre à chaque endpoint) avant tout traitement, avec une
   tolérance de temps.
2. **Idempotence** : une table `stripe_events` stocke l'identifiant de chaque événement traité ; un événement
   reçu deux fois est ignoré.
3. Répondre vite (200) et faire le travail court ; Stripe rejoue les événements en cas d'échec.
4. Ne jamais faire confiance au contenu d'un événement pour un montant : relire l'objet si nécessaire.
5. **Un endpoint pour la plateforme et un pour les comptes connectés** (deux secrets, deux listes
   d'événements).

### 5.11 Environnements et test
- **Mode test** de Stripe pour tout le développement : clés `sk_test_...` et `pk_test_...`, cartes de test
  (par exemple `4242 4242 4242 4242`), comptes connectés de test inscriptibles avec de fausses données.
- **Local** : la vérification au retour suffit pour voir le parcours. Pour tester aussi les webhooks, utiliser la
  **CLI Stripe** : `stripe listen --forward-to localhost:8000/api/coaching/stripe/webhook` (et l'option pour
  transférer aussi les événements des comptes connectés).
- **Production** : clés `sk_live_...`, URL de webhook publique en HTTPS (`https://<domaine>/api/...`), compte
  Stripe de la plateforme **activé** (identité de l'entité légale, coordonnées bancaires, Connect activé).
- Jamais de clé dans le dépôt : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `STRIPE_CONNECT_WEBHOOK_SECRET` dans `.env`, documentées dans `.env.example` avec des valeurs vides.

### 5.12 Ce que nous construisons côté code (sans SDK)
Un petit client `httpx` (`app/services/stripe_api.py`) qui : ajoute l'en-tête `Authorization: Bearer <clé>` et
`Stripe-Account` si besoin, encode les paramètres au format `application/x-www-form-urlencoded` de Stripe
(clés imbriquées `a[b][c]`), pose une **clé d'idempotence** sur chaque création, gère les délais et erreurs
(`StripeError` avec code et message), et expose : `create_account`, `create_account_link`, `get_account`,
`create_login_link`, `create_checkout_session`, `get_checkout_session`, `expire_checkout_session`,
`create_refund`. Plus un module de vérification de signature de webhook (HMAC SHA-256 du couple horodatage et
corps). Tests avec un faux transport `httpx` (aucun appel réseau en test).

### 5.13 Limites à connaître
- Les cartes sont le moyen de paiement de base ; les autres (SEPA, PayPal, Bancontact) se règlent dans le
  tableau de bord et dans Checkout (Q13).
- Un coach non encore activé par Stripe **ne peut pas** être payé : le profil reste non réservable.
- Stripe applique ses propres règles de **vérification** (identité, activité) : un refus d'inscription d'un
  coach ne dépend pas de nous.
- L'e-mail du payeur est collecté par **Stripe** (le site n'a pas d'e-mail pour les élèves) : voir RGPD (13.6).
- Les montants des frais changent avec le pays de la carte (cartes hors Espace économique européen plus
  chères) et avec la conversion de devise (inutile : tout est en euros).

---

## 6. Agenda et disponibilités

### 6.1 Besoin
Le coach définit quand il est disponible. L'élève voit le calendrier du coach et clique un créneau libre. Dès
qu'un créneau est pris, il est **barré d'une croix rouge** avec une **légende** explicite. Tout se lit en un
coup d'œil.

### 6.2 Modèle proposé : semaine type + exceptions
- **Semaine type** (récurrente) : des plages par jour de la semaine (« mardi 18h-22h »). C'est l'essentiel du
  calendrier du coach, saisi une fois.
- **Exceptions** pour une date précise : **fermer** une période (congés, imprévu) ou **ajouter** un créneau
  hors semaine type.
- Les réservations viennent **retirer** de la disponibilité ; rien n'est stocké à l'avance.
- Les heures sont saisies dans le **fuseau du coach** ; l'élève les voit dans **son** fuseau. Le passage à
  l'heure d'été ne décale pas l'heure locale du coach (déjà géré et testé).

Alternative (Q16) : le coach ouvre ses créneaux **semaine par semaine** à la main, sans semaine type. Plus de
contrôle, mais plus de travail et de risque d'oublier.

### 6.3 Grille et granularité
- Cellules de **30 minutes** (Q17), de 6h à 24h par défaut (plage réglable).
- Une séance de 60 minutes occupe 2 cellules ; de 90 minutes, 3.
- Un créneau n'est réservable que si **toute** la durée de l'offre tient dans une plage libre.
- Pause optionnelle entre deux séances (tampon réglable par coach, Q19).

### 6.4 Rendu côté élève (vue semaine)

| État de la cellule | Rendu | Cliquable | Légende |
| --- | --- | --- | --- |
| Libre | fond clair, bordure encre | oui si la durée tient | « Disponible » |
| Réservé | fond gris barré d'une **croix rouge** | non | « Déjà réservé » |
| En cours de réservation par quelqu'un | gris hachuré | non, redevient libre à l'expiration | « En cours de réservation » |
| Fermé (hors plage, congés, trop proche, passé) | fond neutre | non | « Indisponible » |
| Ma séance (si l'élève en a une chez ce coach) | accent rouge plein | non | « Ma séance » |

- **La légende est toujours visible** (sous le calendrier).
- Un créneau pris **n'indique jamais par qui**.
- Au survol d'un créneau libre, les cellules de toute la durée de l'offre choisie se mettent en surbrillance ;
  si la durée ne tient pas, le curseur indique « durée insuffisante ».
- Navigation semaine précédente / suivante, retour à « aujourd'hui », horizon de réservation (par défaut 60
  jours).
- **Mobile** : le calendrier devient une vue jour avec défilement horizontal des jours, mêmes états et même
  légende.
- Accessibilité : chaque cellule est un bouton avec une étiquette (« Mardi 24 novembre, 18h00, disponible »),
  l'état n'est jamais indiqué **par la couleur seule** (croix, hachures, texte), navigation clavier.

### 6.5 Rendu côté coach (édition)
- La même grille, en **mode édition** : on clique-glisse pour peindre ou effacer des plages de la semaine type.
- Une bascule « cette semaine seulement » crée des exceptions plutôt que de modifier la semaine type.
- Les séances réservées apparaissent par-dessus, avec leur statut (à confirmer, confirmée, en attente de
  paiement) et le nom de l'élève.

### 6.6 Règles de réservation
- **Délai de prévenance** minimal (par défaut 12 h, réglable) et **horizon** maximal (60 jours).
- **Verrou sur le coach** pendant la réservation : deux élèves ne peuvent pas prendre le même créneau.
- **Garde du créneau** pendant le paiement (30 minutes) ou l'accord parental (48 h).
- L'élève ne peut pas avoir deux séances qui se chevauchent, ni dépasser un nombre de séances à venir
  (par défaut 5).
- Un coach ne peut pas réserver sa propre séance.
- **Report** (déplacer une séance) : proposé ou non (Q27). Sinon annuler et réserver à nouveau.

### 6.7 Cas limites à traiter
Changement d'heure (23 h / 25 h par jour), séance à cheval sur minuit, fuseau du coach modifié alors que des
séances existent (les séances gardent leur instant UTC), suppression d'une plage couvrant une séance déjà
réservée (interdite ou avertissement), coach suspendu (créneaux masqués, séances à traiter manuellement).

---

## 7. Offres, prix et participants

### 7.1 Une offre
Titre (FR, EN facultatif), description, **durée** (15 minutes à 8 heures), **prix TTC en euros**, **type de
séance** (nombre de participants), actif ou masqué, ordre d'affichage.

### 7.2 Types de séance
| Type | Participants | Exemple (site du coach de test) |
| --- | --- | --- |
| Individuel | 1 | « Coaching Individuel » |
| Duo | 2 | « Coaching DuoQ » |
| Équipe | 3 à 5 | « Coaching Équipe » |
| Formation de coach | 1 | « Formations de coach » |

Duo et équipe : **un seul payeur** réserve ; les autres participants sont ajoutés par leur pseudo (compte du
site facultatif). Le prix est **par séance** (Q31), pas par personne.

### 7.3 Prix
- Fixé librement par le coach, avec un **plancher** et un **plafond** réglables par l'administration (Q4, Q5).
- Le coach voit, **en saisissant son prix**, la commission et sa part nette (« L'élève paie 25,00 €, Le Cercle
  prélève 2,50 €, vous recevez environ 21,87 € après frais Stripe »).
- Modifier un prix n'affecte pas les séances déjà réservées (le prix, la commission et le net sont **copiés**
  sur chaque séance).
- Prix TTC affiché ; si le coach est en franchise de TVA, la mention figure sur son reçu (13.4).

### 7.4 Séries, packs, abonnements
Proposé **hors lancement** (Q32) : une séance = une réservation = un paiement. Les séries existent dans le code
actuel et seraient retirées pour simplifier.

---

## 8. Fiche d'un coach

| Bloc | Contenu | Visible |
| --- | --- | --- |
| Identité | Nom affiché, photo, accroche (FR, EN facultative), localisation | public |
| Présentation | Texte FR/EN, vidéo facultative | public |
| Parcours | Lignes typées (équipe coachée, palmarès, expérience) : titre, structure, rôle, année, lien de preuve ; badge « vérifié » posé par l'administration | public |
| Méthode | Étapes du déroulé d'un coaching (titre, texte), 3 à 6 | public |
| Faits | Postes coachés, langues, spécialités : **grille de 2 lignes et 2 colonnes** | public |
| Offres | Titre, description, durée, prix, type | public |
| Calendrier | Vue semaine avec états et légende | public |
| Transparence | « Membre du Cercle » (posé par l'administration), « Indépendant déclaré » (SIRET renseigné) | public |
| SIRET, fuseau, pause, lien de visio, identifiant Discord | Réglages et statut professionnel | **privé** (coach, administration) ; le lien de visio n'est donné qu'à l'élève après paiement |
| Stripe | Identifiant du compte, état d'activation | privé |

Supprimé par rapport à la première version : le champ « exercé sous le nom ».

**Règle de confidentialité** : aucune coordonnée privée du coach (e-mail, Discord) n'est publique ; elle est
donnée à l'élève après paiement uniquement, dans la confirmation (Q41). Une clause de la charte du coach
interdit de détourner un élève de la plateforme.

**Vérification** : un administrateur marque une référence « vérifiée » après contrôle (page de l'équipe, lien
officiel, confirmation de la structure). Une référence modifiée perd sa vérification.

---

## 9. Modèle de données cible

Conventions du projet : clé `id uuid`, valeurs fermées en `varchar` + `CHECK`, montants en **centimes entiers**,
horodatages `timestamptz` en UTC, `updated_at` écrit par l'application. Le schéma est créé et complété au
démarrage (`app/db/schema.py`) ; il ne supprime jamais de colonne.

### 9.1 Tables (changements notés)

| Table | Colonnes principales | Changement |
| --- | --- | --- |
| `coaching_settings` | `key`, `value` jsonb | clés : commission, délais, plancher et plafond de prix, politique d'annulation, tampon, horizon, grille |
| `coaches` | `user_id`, `player_id`, `slug`, `display_name`, `headline`(+`_en`), `bio`(+`_en`), `photo_url`, `banner_url`, `intro_video_url`, `location`, `languages`, `roles`, `specialties`, `timezone`, `status`, `employment_type`, `siret`, `is_cercle_member`, `auto_confirm`, `buffer_minutes`, `meeting_url`, `discord_handle` | + `stripe_account_id`, `stripe_charges_enabled`, `stripe_payouts_enabled`, `stripe_details_submitted`, `location`, `buffer_minutes`, `discord_handle` ; - `legal_name` |
| `coach_method_steps` | `coach_id`, `position`, `title`, `body` | **nouvelle** |
| `coach_references` | `coach_id`, `kind`, `title`, `organisation`, `role`, `placement`, `year`, `url`, `verified_at`, `verified_by` | + `role` |
| `coach_offers` | `coach_id`, `title`(+`_en`), `description`(+`_en`), `session_type`, `participants`, `duration_minutes`, `price_cents`, `is_active`, `sort_order` | `price_cents` > 0 obligatoire ; `format`, `series_*`, `capacity` supprimés |
| `coach_availability_rules` | `coach_id`, `weekday`, `start_time`, `end_time`, `valid_from`, `valid_until` | inchangée |
| `coach_availability_exceptions` | `coach_id`, `starts_at`, `ends_at`, `kind` (`block`, `extra`), `note` | inchangée |
| `guardian_authorizations` | `user_id`, `guardian_name`, `guardian_email`, `token_hash`, `expires_at`, `authorized_at`, `terms_version` | inchangée |
| `bookings` | `offer_id`, `coach_id`, `starts_at`, `ends_at`, `status`, `held_until`, `price_cents`, `commission_bp`, `commission_cents`, `coach_net_cents`, `meeting_url`, `cancelled_by`, `cancel_reason`, rappels | + `payer_user_id`, `payer_kind` (`student`, `guardian`) ; - `series_*` |
| `booking_participants` | `booking_id`, `user_id`, `guardian_authorization_id`, `note` | + `display_name` (participant sans compte), `user_id` facultatif |
| `payments` | `booking_id`, `stripe_checkout_session_id`, `stripe_payment_intent_id`, `stripe_charge_id`, `amount_cents`, `application_fee_cents`, `currency`, `status`, `refunded_cents`, `refunded_fee_cents`, `failure_code`, `receipt_url`, `created_at` | **nouvelle** |
| `refunds` | `payment_id`, `stripe_refund_id`, `amount_cents`, `reason`, `initiated_by`, `created_at` | **nouvelle** (historique des remboursements, partiels compris) |
| `disputes` | `payment_id`, `stripe_dispute_id`, `amount_cents`, `reason`, `status`, `due_by`, `created_at` | **nouvelle** |
| `stripe_events` | `event_id` unique, `type`, `account`, `processed_at` | **nouvelle** (idempotence) |
| `session_notes` | `booking_id`, `author_user_id`, `content`, `shared_with_student` | inchangée |
| `users` | `birth_date` | inchangée |

### 9.2 Contraintes d'intégrité à poser
- `coach_offers.price_cents > 0`.
- `bookings.ends_at > starts_at`, un seul paiement actif par séance.
- `payments.stripe_checkout_session_id` unique, `stripe_events.event_id` unique.
- `commission_cents + coach_net_cents <= price_cents` (la différence = frais éventuels).

### 9.3 Conservation des données (Q66)
| Donnée | Proposition |
| --- | --- |
| Séances et paiements | 10 ans (obligation comptable pour les pièces de vente), compte supprimé : anonymisation de l'élève |
| Date de naissance | tant que le compte existe |
| Demande d'accord parental non utilisée | 30 jours après expiration |
| Preuve d'accord parental | 12 mois |
| Notes de séance | tant que le compte existe |
| Événements Stripe | 12 mois (idempotence et diagnostic) |

---

## 10. API cible

Préfixe `/api/coaching`. Réponses d'erreur métier : `{ "detail": { "code": "...", "message": "..." } }` (le
code est stable et lu par le frontend).

### 10.1 Public et élève
| Route | Rôle |
| --- | --- |
| `GET /coaches` | Liste des coachs actifs prêts à encaisser, avec prix minimum et prochain créneau |
| `GET /coaches/{slug}` | Profil complet : fiche, parcours, méthode, offres |
| `GET /coaches/{slug}/calendar?week=` | **Calendrier d'une semaine** : cellules avec état (libre, réservé, en cours, fermé), sans identité |
| `POST /coaches/{slug}/bookings` | Réserve un créneau et ouvre le paiement (renvoie l'adresse Stripe) |
| `GET /bookings/{id}/payment-status` | Vérification au retour de Stripe (relit la session et confirme) |
| `GET /bookings`, `POST /bookings/{id}/cancel` | Mes séances, annulation |
| `GET /student` | Ce que le formulaire doit demander (date de naissance, représentant) |
| `GET /guardian/{token}`, `POST /guardian/{token}` | Page du représentant légal |

### 10.2 Espace coach (`/api/coaching/coach`)
Profil (lecture, enregistrement, soumission), offres (CRUD), disponibilités (semaine type, exceptions),
séances (liste, confirmer, refuser, annuler, terminer, absent, note), **Stripe** :
`POST /stripe/onboarding` (lien d'inscription), `GET /stripe/status`, `POST /stripe/dashboard` (lien du tableau
de bord Express).

### 10.3 Administration (`/api/admin/coaching`, permission `coaching`)
Coachs (créer, mettre à jour, vérifier une référence), réglages, séances (liste, annulation), **paiements**
(liste, remboursement total ou partiel), litiges (liste, lien vers Stripe).

### 10.4 Stripe
`POST /api/coaching/stripe/webhook` (plateforme) et `POST /api/coaching/stripe/webhook/connect` (comptes
connectés) : signature vérifiée, idempotence, traitement court.

---

## 11. Interface

### 11.1 Principes
- DA du site : papier, encre, un accent rouge ; variables de `theme.css`, composants de `da.css` ; aucune
  couleur en dur.
- Une page = un objectif. Le chemin de réservation est visible sans défilement sur ordinateur.
- Clavier, lecteur d'écran, `prefers-reduced-motion` respectés.

### 11.2 Profil d'un coach (écran principal)
- **Ordinateur** : deux colonnes égales. **Gauche** : en-tête (photo, nom, accroche, badges), présentation,
  **faits en grille 2 x 2** (postes, langues, spécialités, localisation), parcours (frise), méthode, offres.
  **Droite (50 % de la largeur, collée en haut)** : choix de l'offre, **calendrier semaine**, légende, récapitulatif
  et bouton de paiement.
- **Tablette et mobile** : une colonne ; le calendrier arrive après les offres, en **vue jour** défilante ; un
  bouton « Réserver » reste accroché en bas de l'écran.
- États : chargement (squelettes), aucun créneau (« Aucune disponibilité dans les 8 prochaines semaines »),
  coach non réservable (« Ce coach finalise son inscription »), erreur réseau, créneau pris pendant la
  sélection (message et actualisation).

### 11.3 Liste des coachs
Cartes (photo, nom, accroche, postes, langues, « à partir de X € », prochain créneau, badges). Filtres : poste,
langue, disponibilité. Tri : ordre alphabétique (pas de mise en avant payante, affiché dans l'encart
« Transparence »).

### 11.4 Récapitulatif et paiement
Étape claire avec : coach, offre, date et heure (fuseau affiché), prix TTC, case d'engagement « le coach ne joue
jamais sur mon compte », cases **CGV** et **renonciation au droit de rétractation**, bouton « Payer X € ».
Retour sur le site : écran de confirmation avec ajout à l'agenda et prochaines étapes.

### 11.5 Mes séances
À venir et passées, statut lisible, bouton d'annulation avec rappel de la politique (« Remboursement intégral
jusqu'au ... »), lien de visio quand confirmée, compte rendu partagé, reçu Stripe.

### 11.6 Espace coach
Onglets : Séances, Calendrier (grille d'édition), Offres, Profil, **Paiements** (état Stripe, bouton d'inscription
ou de tableau de bord, revenus). Bandeau d'état du profil (brouillon, en attente, actif, suspendu) avec ce qui
manque.

### 11.7 Administration
Coachs, références à vérifier, séances, paiements et remboursements, litiges, réglages (commission, prix min/max,
délais, politique d'annulation).

### 11.8 Langues
Pages publiques en français et en anglais (comme le reste du site) ; espace coach et administration en français
(Q55).

---

## 12. Notifications

Canal des élèves : **message privé Discord** du bot du classement (pas d'e-mail sur le site). Canal des
représentants légaux : **e-mail**. Canal des coachs : message privé Discord.

| Événement | Élève | Coach | Représentant légal | Administration |
| --- | --- | --- | --- | --- |
| Demande d'accord parental | | | e-mail avec lien | |
| Paiement abouti, séance confirmée | message + lien de visio | message | | |
| Séance à accepter (si validation manuelle) | message d'attente | message avec boutons dans l'espace coach | | |
| Séance refusée ou annulée | message + remboursement indiqué | message | | |
| Rappel 24 h et 1 h | oui | oui | | |
| Compte rendu partagé | message | | | |
| Compte Stripe incomplet ou désactivé | | message | | alerte |
| Versement refusé | | message | | |
| Litige bancaire ouvert | | | | alerte (salon privé) |
| Paiement échoué de façon répétée | | | | alerte |

Un message privé Discord échoue si la personne refuse les messages du serveur : l'erreur est journalisée sans
bloquer l'action.

---

## 13. Légal, fiscal et conformité

> Aide à la décision, pas un avis juridique. À valider par un juriste et un comptable avant l'ouverture.

### 13.1 Riot Games
- Monétiser un produit utilisant l'API exige qu'il soit **enregistré et approuvé** (clé de production). Le projet
  tourne encore avec une clé de développement. **Le paiement ne doit pas ouvrir au public avant l'approbation.**
- Un **niveau gratuit** doit exister (classement, équipes, actualités : c'est le cas). Le contenu payant doit être
  « transformatif » et le prix ne doit pas être abusif.
- Le **boosting déguisé en coaching** est cité comme atteinte à l'intégrité du jeu dans la politique d'un autre
  jeu de Riot ; à vérifier pour League of Legends. Dans tous les cas : interdiction écrite du partage de compte
  et du « boost » dans les CGV et la charte du coach.
- Les rangs affichés viennent de la base (jamais d'appel Riot au rendu) ; aucune promesse de rang ou de résultat.
- Les illustrations Riot en contexte commercial sont à vérifier dans leur politique de propriété intellectuelle.
- **Action** : déclarer la fonctionnalité à Riot avant l'ouverture (Q64).

### 13.2 Droit de la consommation (vente en ligne à des particuliers)
- **Conditions générales de vente** accessibles et acceptées à chaque paiement : identité du vendeur, prix TTC,
  déroulement, politique d'annulation et de remboursement, garanties, médiation.
- **Droit de rétractation** (14 jours pour un service à distance) : pour exécuter la séance **avant** la fin du
  délai, l'élève doit le demander expressément et reconnaître qu'il perd son droit une fois la prestation
  entièrement exécutée. Cases dédiées au paiement, conservées avec la réservation.
- **Médiateur de la consommation** à désigner et à citer dans les CGV (obligatoire pour vendre à des
  consommateurs). À prévoir pour l'EI (Q60).
- **Loyauté des plateformes** (Code de la consommation, art. L111-7) : indiquer les critères de classement
  (ordre alphabétique), la qualité de professionnel du coach, l'existence et le montant de la commission.
- **Avis** (hors lancement) : seulement d'élèves ayant suivi une séance, marqués « avis vérifié ».
- Qui est le **vendeur** dans les CGV : le coach (paiement direct) ou le Cercle (paiement depuis la plateforme).
  C'est la conséquence juridique directe du choix Q10.

### 13.3 Statut des coachs
- **Indépendants** (auto-entrepreneur ou société, SIRET) : le Cercle ne leur impose ni horaires, ni méthodes, ni
  tarifs au-delà des bornes de la plateforme, sous peine de **requalification en salariat**. Un contrat ou des
  conditions d'utilisation de la plateforme ("charte du coach") fixent les règles.
- **Salariés de la structure** (plus tard) : flux différent (pas de commission, facturation par la structure) :
  non traité au lancement ; le champ `employment_type` l'anticipe.

### 13.4 TVA et fiscalité (comptable requis)
- **Commission du Cercle** : chiffre d'affaires de l'EI d'Antoine. Seuils de franchise de TVA à vérifier ; en
  paiement direct, la TVA de la structure ne porte que sur la commission.
- **Coach en franchise en base de TVA** (micro-entrepreneur) : mention « TVA non applicable, art. 293 B du CGI »
  sur son reçu ; le prix TTC affiché est alors égal au prix HT.
- **Reçus et factures** : Stripe envoie un reçu de paiement. La **facture** de la prestation est du ressort du
  coach (vendeur) ; la structure facture sa commission au coach (relevé mensuel). À organiser (Q62).
- **DAC7** : les opérateurs de plateforme numérique déclarent chaque année à l'administration fiscale les
  revenus perçus par leurs vendeurs (amende possible en cas de manquement). À confirmer avec le comptable :
  répartition des obligations avec Stripe, seuils applicables aux services.
- **Changement d'entité** : si la future structure remplace l'EI, le compte Stripe de la plateforme appartient à
  l'entité légale initiale. Changer d'entité suppose un **nouveau compte Stripe** et la **réinscription de tous
  les coachs** (Q3). À anticiper dès maintenant.

### 13.5 Mineurs
- Accès à partir de **13 ans**, accord d'un représentant légal pour tout moins de 18 ans, valable 12 mois.
- Validité du contrat d'un mineur : l'accord parental est la protection ; qui paie (Q50) change la
  responsabilité du paiement.
- Règles de sécurité pour les séances avec un mineur : séances sur un canal traçable (Discord, lien de la
  plateforme), jamais en messages privés hors plateforme ; la charte du coach le rappelle.
- Aucune donnée d'état civil n'est publique ; la date de naissance n'est jamais affichée.

### 13.6 RGPD
Nouvelles données ou nouveaux destinataires à documenter (`frontend/src/legal/coaching.ts` et
`documents.ts`, puis `LEGAL_VERSION` / `TERMS_VERSION`) :
- **Stripe** : sous-traitant et responsable de traitement pour ses obligations (vérification d'identité des
  coachs, lutte contre la fraude). Il collecte l'**e-mail** et les données de carte du payeur ; le site ne les
  stocke pas (Q15). Transferts hors Union européenne encadrés.
- Date de naissance, nom et e-mail du représentant légal, réservations, paiements (identifiants Stripe,
  montants, statuts), notes de séance, litiges.
- **Durées de conservation** (9.3) et droit à l'effacement : une séance payée doit être conservée pour la
  comptabilité ; l'élève est anonymisé plutôt que supprimé.
- Registre des traitements à mettre à jour (`docs/legal.md`).

### 13.7 Conditions de Stripe
Utilisation de Connect soumise à l'**accord de plateforme** et à l'**accord des comptes connectés** de Stripe
(les coachs l'acceptent à l'inscription). Les activités interdites ou restreintes sont listées par Stripe : le
coaching entre normalement dans le cadre, mais à confirmer à l'activation du compte (déclaration d'activité
exacte, site complet avec CGV, prix et politique de remboursement visibles avant le paiement).

### 13.8 Assurance
Responsabilité civile professionnelle de la structure (intermédiation) et des coachs : à examiner (Q65).

---

## 14. Sécurité et anti-abus

| Risque | Mesure |
| --- | --- |
| Double réservation | Verrou sur le coach, revérification dans la même transaction, contrainte d'unicité sur le paiement |
| Faux webhook | Vérification de signature, tolérance de temps, secrets distincts, journalisation des rejets |
| Rejeu de webhook | Table `stripe_events` unique |
| Double paiement | Clé d'idempotence par réservation, session Checkout unique par tentative |
| Fraude à la carte | Radar de Stripe (inclus), 3-D Secure automatique, plafond de séances à venir, délai de prévenance |
| Créneaux gardés sans payer | Expiration de la garde, fermeture de la session Stripe |
| Contournement de la commission | Coordonnées privées, charte du coach, lien de visio après paiement |
| Détournement de mineurs | Canal traçable, charte, signalement et suspension depuis l'administration |
| Fuite de clé | `.env` seulement, jamais dans le dépôt ni les journaux ; clés restreintes ; rotation possible |
| Abus de l'API | Limitation de débit par adresse sur les créations de réservation et le webhook |
| Fuite de données | Aucune donnée de carte chez nous ; l'identité d'un réservant n'est jamais visible d'un autre élève |
| Élévation de droits | Chaque route vérifie le droit (`coaching`), la propriété de la séance ou du profil |
| Injection | Requêtes paramétrées, validation Pydantic, échappement des e-mails |

---

## 15. Qualité, tests et exploitation

### 15.1 Tests
- **Unitaires purs** : créneaux, commission, âge, signature de webhook, encodage des paramètres Stripe.
- **API (PostgreSQL)** : cycle complet de réservation, concurrence, mineurs, annulation et remboursement,
  webhooks (rejeu, signature invalide, ordre inversé), vérification au retour, expiration de la garde.
- **Client Stripe** : faux transport `httpx`, aucune requête réelle ; vérification des paramètres envoyés
  (`application_fee_amount`, `Stripe-Account`, clé d'idempotence).
- **Frontend** : compilation TypeScript, lint, parcours manuel sur les écrans clés.
- **Test réel en mode test Stripe** par vous : compte coach, inscription, paiement avec carte de test,
  remboursement.

### 15.2 Observabilité
Journalisation de chaque événement Stripe (sans données sensibles), alertes Discord pour litiges et échecs de
paiement répétés, page d'administration des paiements, journal d'audit pour toute action de remboursement.

### 15.3 Sauvegardes et reprise
La base est sauvegardée (`deploy/backup-postgres.sh`). Les paiements sont reconstituables depuis Stripe (source
de vérité) : une tâche de **réconciliation** compare périodiquement nos paiements aux siens.

### 15.4 Exploitation courante
Qui répond aux litiges, qui rembourse, qui valide un coach, qui parle à Stripe : à nommer (Q69).

---

## 16. Mise en production

### 16.1 Avant l'ouverture (liste de contrôle)
- [ ] Clé de production Riot **approuvée**.
- [ ] Compte Stripe de la plateforme **activé** (identité de l'entité légale, IBAN, Connect activé, activité
      déclarée).
- [ ] Webhooks Stripe créés en production (plateforme et comptes connectés), secrets en `.env`.
- [ ] CGV, politique de confidentialité et mentions **validées par un juriste**.
- [ ] Médiateur de la consommation désigné et cité.
- [ ] Comptable consulté (TVA, facturation de la commission, DAC7).
- [ ] SMTP, `SITE_URL`, bot Discord configurés.
- [ ] Premier coach inscrit sur Stripe en production et testé avec un vrai paiement remboursé.
- [ ] Sauvegarde de la base vérifiée.
- [ ] Charte du coach rédigée et acceptée par chaque coach.

### 16.2 Déploiement
La fusion de la branche dans `main` ouvre le coaching (pas de drapeau). Les tables se créent au démarrage. Aucune
modification de `docker-compose.yml` n'est nécessaire (nouvelles variables d'environnement uniquement).

### 16.3 Lancement progressif (Q74)
Recommandé : **bêta privée** avec un coach et des élèves invités (vrai paiement, vrais remboursements) avant
l'ouverture publique.

---

## 17. Risques

| Risque | Gravité | Probabilité | Parade |
| --- | --- | --- | --- |
| Riot refuse ou retarde l'approbation | Bloquant | Moyenne | Déclarer tôt, garder le paiement fermé jusque-là |
| Changement d'entité (EI vers structure) | Élevée | Haute | Décider avant (Q3) ou accepter la réinscription |
| Litiges bancaires à la charge de la plateforme (Express) | Moyenne | Faible | CGV claires, preuves archivées, politique d'annulation, délai de versement |
| Commission trop faible après frais Stripe | Moyenne | Haute | Chiffrer le seuil, choisir qui paie les frais (Q6), plancher de prix |
| Requalification des coachs en salariés | Élevée | Faible | Charte, absence de subordination, indépendance réelle |
| Contournement de la plateforme | Moyenne | Moyenne | Coordonnées privées, charte, visio après paiement |
| Mineur en contact avec un coach | Élevée | Faible | Accord parental, canal traçable, charte, signalement |
| Données personnelles (Stripe, mineurs) | Moyenne | Faible | Textes à jour, minimisation, durées |
| Complexité du calendrier | Moyenne | Moyenne | Spécification précise (section 6), tests de créneaux |
| Webhooks manqués | Moyenne | Faible | Vérification au retour, réconciliation périodique |

---

## 18. Questionnaire

Mode de réponse : écrire à la suite de `Réponse :`. **[BLOQUANT]** = nécessaire pour commencer. Une
recommandation est donnée pour chaque question : « ok » la valide.

### A. Entité, argent et commission

**Q1. [BLOQUANT] Compte Stripe : qui l'ouvre et à quel nom ?** Stripe demande l'identité de l'entité légale, un
IBAN, la description de l'activité. Je recommande de créer **tout de suite un compte de test** (aucune
démarche légale) à votre nom pour le développement, et de ne créer le compte de production qu'au moment de
l'ouverture, au nom de l'entité retenue.
*Recommandation : compte de test maintenant, compte de production plus tard.*
Réponse :

**Q2. [BLOQUANT] Clés de test.** Après création du compte de test et activation de Connect, copier `sk_test_...`
(clé secrète) dans votre `.env` local (jamais dans le dépôt) ; je n'ai pas besoin de la voir si vous la posez
vous-même. Le secret des webhooks de test vient de la CLI Stripe ou du tableau de bord.
*Recommandation : ok.*
Réponse :

**Q3. [BLOQUANT] Entité de la plateforme.** Le compte de production appartient à l'entité qui encaisse la
commission. Si c'est l'EI d'Antoine aujourd'hui et une structure plus tard, il faudra **créer un nouveau compte
Stripe et réinscrire tous les coachs** au changement. Voulez-vous (a) lancer avec l'EI en acceptant la
migration, (b) attendre la création de la structure, (c) créer la structure d'abord ?
*Recommandation : (a) si le délai de création de la structure est incertain, avec une procédure de migration
documentée.*
Réponse :

**Q4. Taux de commission par défaut.** 10 % réglable dans l'administration. Une **commission minimale par
séance** (par exemple 1 €) pour que le montant couvre les frais fixes ? Un taux dégressif ?
*Recommandation : 10 %, pas de minimum, pas de dégressivité au lancement.*
Réponse :

**Q5. Prix : plancher et plafond.** Valeurs par défaut réglables.
*Recommandation : plancher 10 €, pas de plafond.*
Réponse :

**Q6. Qui supporte les frais Stripe ?** (a) le coach (déduits de sa part), (b) la plateforme (pris sur la
commission), (c) répartis. Impact : à 25 € et 10 %, la plateforme perd presque toute sa commission si elle
paie (2,50 € - 0,63 € environ).
*Recommandation : (a) le coach, annoncé dans l'écran de saisie du prix.*
Réponse :

**Q7. Frais mensuels par compte connecté actif** (environ 2 €, si la plateforme gère la tarification) et frais
par versement : qui les paie ? Vérifiez votre tarification Stripe France.
*Recommandation : laisser Stripe gérer la tarification si possible (inscription gratuite), sinon (a).*
Réponse :

**Q8. Calendrier des versements aux coachs.** Quotidien (défaut Stripe), hebdomadaire ou mensuel ? Plus lent =
plus de marge pour rembourser sans solde négatif.
*Recommandation : hebdomadaire.*
Réponse :

### B. Stripe : choix techniques

**Q9. [BLOQUANT] Type de compte des coachs.** Express (inscription hébergée, la plateforme porte les pertes) ou
Standard (le coach a un compte Stripe complet et porte ses pertes, inscription moins guidée).
*Recommandation : Express.*
Réponse :

**Q10. [BLOQUANT] Type de paiement : qui est le vendeur ?** Direct (le coach est le vendeur, la TVA du Cercle
ne porte que sur la commission) ou depuis la plateforme (le Cercle est le vendeur et encaisse le prix entier).
*Recommandation : direct, sous réserve de l'avis du comptable.*
Réponse :

**Q11. Acceptez-vous le risque résiduel (Express) ?** Litige perdu ou solde négatif d'un coach retombent sur la
plateforme. Atténuations : politique d'annulation, versements hebdomadaires, charte du coach.
*Recommandation : oui.*
Réponse :

**Q12. Versement instantané** pour les coachs (frais d'environ 1 %). *Recommandation : non au lancement.*
Réponse :

**Q13. Moyens de paiement.** Cartes + Apple Pay et Google Pay (portefeuilles de cartes) uniquement, ou aussi
SEPA, PayPal, Bancontact ? *Recommandation : cartes et portefeuilles seulement ; ajouter plus tard.*
Réponse :

**Q14. 3-D Secure et Radar.** Authentification automatique selon le risque (par défaut) et outils anti-fraude
de Stripe. *Recommandation : défauts de Stripe.*
Réponse :

**Q15. E-mail du payeur.** Stripe le collecte pour son reçu ; le site n'en a pas pour les élèves. Voulez-vous
**le stocker** (utile pour le support, contrepartie RGPD) ou **seulement** le laisser chez Stripe ?
*Recommandation : ne pas le stocker.*
Réponse :

**Q16. Reçu et facture.** Reçu Stripe suffisant au lancement, la facture de la prestation étant du ressort du
coach (vendeur) ? Faut-il que le site génère une facture ? *Recommandation : reçu Stripe + facture du coach ;
relevé mensuel de commission du Cercle vers chaque coach.*
Réponse :

**Q17. Nom affiché sur le relevé bancaire de l'élève** (par défaut le nom du coach en paiement direct, ou
« LE CERCLE COACHING ») *Recommandation : « LE CERCLE - nom du coach » si possible, pour limiter les litiges.*
Réponse :

### C. Agenda et réservation

**Q18. [BLOQUANT] Modèle de l'agenda.** (a) semaine type répétée + exceptions, (b) créneaux ouverts à la main
semaine par semaine. *Recommandation : (a).*
Réponse :

**Q19. Granularité et plage horaire.** Cellules de 30 minutes, de 6h à 24h. Pause entre deux séances (tampon par
coach, 0 par défaut). *Recommandation : ok.*
Réponse :

**Q20. Horizon et délai de prévenance.** Réservation jusqu'à 60 jours à l'avance, au moins 12 h avant.
*Recommandation : ok ; ou 48 h de délai pour laisser le temps au coach.*
Réponse :

**Q21. Garde du créneau pendant le paiement.** 30 minutes (minimum d'une session Checkout, d'après mes
informations). *Recommandation : 30 minutes.*
Réponse :

**Q22. Nombre maximum de séances à venir par élève.** *Recommandation : 5.*
Réponse :

**Q23. Un coach qui supprime une plage couvrant une séance réservée** : (a) interdit, (b) avertit puis annule et
rembourse. *Recommandation : (a), il doit annuler explicitement la séance.*
Réponse :

**Q24. Validation par le coach.** (a) confirmation automatique au paiement, (b) le coach accepte chaque demande
(paiement autorisé puis capturé, validité 7 jours). *Recommandation : (a). Si (b), un délai d'acceptation de
24 h avec annulation automatique.*
Réponse :

**Q25. Que voit l'élève pour un créneau pris ?** Croix rouge sans identité, légende (« Déjà réservé »). Autre
rendu souhaité (grisé seulement) ? *Recommandation : croix rouge + hachures pour « en cours ».*
Réponse :

**Q26. Vue mobile du calendrier** : vue jour défilante. *Recommandation : ok.*
Réponse :

**Q27. Report d'une séance.** (a) pas de report, annuler et réserver (b) report libre jusqu'à N heures avant,
sans nouveau paiement. *Recommandation : (a) au lancement.*
Réponse :

### D. Offres et participants

**Q28. Durées proposées.** Libres de 15 minutes à 8 heures, ou durées fixes (30, 60, 90, 120) ?
*Recommandation : libres par pas de 15 minutes.*
Réponse :

**Q29. Premier échange gratuit (appel découverte).** Le site du coach de test demande un premier échange avant de
réserver. Contradiction avec « pas de gratuit ». (a) aucun, (b) un appel découverte de 15 minutes non payant
mais réservé sur la plateforme (pas de paiement, pas de commission), (c) un appel payant très court.
*Recommandation : (a).*
Réponse :

**Q30. Types de séance.** Individuel, duo, équipe, formation de coach. *Recommandation : ok aux quatre.*
Réponse :

**Q31. Prix duo et équipe.** Prix unique par séance, ou prix par personne ? *Recommandation : prix par séance.*
Réponse :

**Q32. Packs et séries** (par exemple 4 séances par mois, offre du coach de test) : hors lancement.
*Recommandation : hors lancement, retirer les séries du code.*
Réponse :

**Q33. Participants d'un duo ou d'une équipe.** Pseudo uniquement, ou compte du site obligatoire ? Doivent-ils
accepter ? *Recommandation : pseudos, pas de compte obligatoire.*
Réponse :

**Q34. Condition « compte League of Legends actif ».** Exiger qu'un compte Riot soit lié au profil de l'élève
(nous n'affichons que nos données) ? *Recommandation : non obligatoire, case de déclaration seulement.*
Réponse :

### E. Annulation, remboursement, litiges

**Q35. [BLOQUANT] Politique d'annulation par l'élève.** (a) remboursement intégral jusqu'à 24 h avant, rien
après ; (b) intégral jusqu'à 48 h, 50 % entre 48 h et 24 h, rien après ; (c) autre.
*Recommandation : (a).*
Réponse :

**Q36. Annulation par le coach.** Remboursement intégral et automatique, avec une pénalité éventuelle pour le
coach en cas d'annulations répétées (suspension). *Recommandation : intégral + suivi par l'administration.*
Réponse :

**Q37. Absence de l'élève.** Pas de remboursement ; le coach peut déclarer « élève absent ». Absence du coach :
remboursement intégral. *Recommandation : ok.*
Réponse :

**Q38. Remboursement de la commission.** En cas de remboursement, la commission est-elle rendue (paramètre
`refund_application_fee`) ? *Recommandation : oui, toujours.*
Réponse :

### F. Coachs

**Q39. Inscription d'un coach.** (a) l'administration crée le profil, (b) formulaire de candidature public avec
validation. *Recommandation : (a) au lancement.*
Réponse :

**Q40. Exigences.** SIRET obligatoire, compte Stripe actif obligatoire pour être réservable, références
vérifiées facultatives. *Recommandation : ok.*
Réponse :

**Q41. Coordonnées du coach.** Jamais publiques ; l'identifiant Discord ou le lien de visio est donné à
l'élève après paiement. *Recommandation : ok.*
Réponse :

**Q42. Charte du coach** à faire accepter (indépendance, interdiction du partage de compte et du boost,
canal traçable pour les mineurs, couverture des soldes négatifs, interdiction de détourner un élève,
confidentialité). Voulez-vous la rédiger avec un juriste ou que je propose un premier texte ?
*Recommandation : je propose un texte, validé ensuite par un juriste.*
Réponse :

**Q43. Salariés de la structure** : hors lancement. *Recommandation : ok.*
Réponse :

**Q44. Suspension d'un coach.** Que devient une séance à venir : annulation et remboursement automatiques, ou
traitement manuel ? *Recommandation : manuel, avec alerte à l'administration.*
Réponse :

**Q45. Modification du prix.** Libre à tout moment pour les nouvelles réservations. *Recommandation : ok.*
Réponse :

**Q46. Statistiques du coach** (revenus, nombre de séances) dans son espace. *Recommandation : simples, issues de
nos données.*
Réponse :

### G. Élèves et mineurs

**Q47. Âge minimum.** 13 ans. *Recommandation : ok (à aligner sur les CGU).*
Réponse :

**Q48. Date de naissance.** Demandée à la première réservation, retenue ensuite. *Recommandation : ok.*
Réponse :

**Q49. Durée de validité de l'accord parental.** 12 mois pour toutes les séances du compte.
*Recommandation : ok.*
Réponse :

**Q50. [BLOQUANT] Qui paie pour un mineur ?** (a) le représentant légal par un lien Stripe reçu par e-mail,
(b) l'élève avec une carte à son nom après l'accord. *Recommandation : (a).*
Réponse :

**Q51. Séances d'un mineur.** Obligation d'un canal traçable, copie du compte rendu au parent ? *Recommandation :
canal traçable obligatoire, pas de copie systématique.*
Réponse :

**Q52. Messagerie élève-coach avant réservation.** Aucune ; un champ « note pour le coach » à la réservation
suffit. *Recommandation : ok.*
Réponse :

**Q53. Avis des élèves.** Hors lancement. *Recommandation : ok.*
Réponse :

### H. Interface et contenu

**Q54. Mise en page.** Calendrier sur la moitié droite de l'écran, collé en haut ; faits en grille 2 x 2.
*Recommandation : ok.*
Réponse :

**Q55. Langues.** Pages publiques FR et EN ; espace coach et administration FR. *Recommandation : ok.*
Réponse :

**Q56. Images.** Téléversement depuis l'espace coach (photo, bannière), comme l'administration.
*Recommandation : oui.*
Réponse :

**Q57. Référencement.** Données structurées (page de service avec offres) et entrée dans le plan du site pour
chaque coach actif. *Recommandation : oui.*
Réponse :

**Q58. Ton et vocabulaire.** « Coach », « séance », « réserver » ; tutoiement comme le reste du site.
*Recommandation : ok.*
Réponse :

**Q59. Couleurs des états du calendrier.** Libre (encre), réservé (gris + croix rouge), en cours (hachures),
fermé (neutre), ma séance (rouge plein). Un état « réservé » en doré à la place de la croix ? *Recommandation :
croix rouge.*
Réponse :

### I. Légal et conformité

**Q60. [BLOQUANT à l'ouverture] Médiateur de la consommation.** Lequel (liste de la Commission d'évaluation et
de contrôle de la médiation) ? À qui s'adresser pour l'EI ? *Recommandation : adhérer à un médiateur agréé avant
l'ouverture.*
Réponse :

**Q61. CGV du coaching.** Je rédige un premier jet, un juriste valide. *Recommandation : ok.*
Réponse :

**Q62. TVA et facturation.** L'EI est-elle assujettie à la TVA ? Les coachs aussi ? Un comptable est-il
disponible pour valider le schéma (paiement direct, commission facturée au coach) ? *Recommandation : consulter
un comptable avant l'ouverture.*
Réponse :

**Q63. DAC7.** Qui prend en charge la déclaration annuelle (comptable, Stripe, vous) ? *Recommandation :
comptable, avec export des revenus par coach depuis le site.*
Réponse :

**Q64. [BLOQUANT à l'ouverture] Approbation Riot.** Où en est la demande de clé de production ? La
fonctionnalité de coaching payant est-elle déclarée ? *Recommandation : l'indiquer dans la demande.*
Réponse :

**Q65. Assurance** de responsabilité civile professionnelle pour la structure ? *Recommandation : renseignez-vous
auprès d'un courtier.*
Réponse :

**Q66. Durées de conservation** (9.3). *Recommandation : ok.*
Réponse :

**Q67. Vendeur dans les CGV.** Conséquence de Q10 : le coach (direct) ou le Cercle. *Recommandation : suit
Q10.*
Réponse :

**Q68. Rétractation.** Texte de renonciation demandé au paiement (cases séparées de l'acceptation des CGV).
*Recommandation : ok.*
Réponse :

### J. Exploitation

**Q69. Qui fait quoi ?** Qui valide un coach, qui rembourse, qui répond aux litiges bancaires, qui est le contact
support (adresse e-mail dédiée) ? *Recommandation : nommer deux personnes (vous et Antoine) avec une adresse
`coaching@` au nom de domaine.*
Réponse :

**Q70. Remboursement manuel par l'administration** (total ou partiel, avec motif journalisé). *Recommandation :
oui.*
Réponse :

**Q71. Alertes.** Salon Discord privé pour : litiges, paiements échoués répétés, comptes coachs désactivés,
versements refusés. *Recommandation : oui.*
Réponse :

**Q72. Domaine et URL de webhook en production.** Quel domaine définitif (`www.le-cercle-esport.fr` n'est pas
encore confirmé) ? *Recommandation : à confirmer avant l'activation de Stripe en production.*
Réponse :

**Q73. Indicateurs à suivre** dans l'administration (3.4). *Recommandation : séances, chiffre d'affaires,
commission, taux d'annulation.*
Réponse :

**Q74. Plan de lancement.** Bêta privée avec un coach (le coach de test) et des élèves invités, vrai paiement,
puis ouverture publique. *Recommandation : ok.*
Réponse :

**Q75. Date visée** pour la bêta privée et pour l'ouverture publique.
Réponse :

### K. Coach de test

**Q76. Identifiant Discord du coach de test** (pour lier son compte) et **accord du coach** pour afficher ses
informations, à partir des données de l'annexe A ?
Réponse :

**Q77. Données à confirmer avec lui** (annexe A) : nom exact (Arnaud ou Simon), références réellement
revendiquées (Bwipo, KC), années et résultats, postes, langues, tarifs et durées, politique d'annulation.
Réponse :

**Q78. Offre « spéciale et gratuite »** de son site (rapport d'analyste à partir de 4 séances par mois) :
écartée (la gratuité n'existe pas) ou reprise comme offre payante ? *Recommandation : écartée.*
Réponse :

---

## 19. Glossaire

- **Plateforme** : Le Cercle, qui possède le compte Stripe principal.
- **Compte connecté** : compte Stripe d'un coach, rattaché à la plateforme.
- **Express / Standard / Custom** : niveaux d'autonomie et de responsabilité d'un compte connecté.
- **Paiement direct (direct charge)** : le paiement est créé sur le compte du coach.
- **Paiement depuis la plateforme (destination charge)** : le paiement est créé sur la plateforme puis
  transféré au coach.
- **Frais de plateforme (application fee)** : la commission du Cercle, prélevée automatiquement.
- **Checkout** : page de paiement hébergée par Stripe.
- **Webhook** : appel envoyé par Stripe à notre serveur pour signaler un événement.
- **Idempotence** : propriété d'une opération qui peut être rejouée sans effet supplémentaire.
- **Autorisation / capture** : réservation des fonds sur la carte, puis encaissement effectif.
- **Litige (chargeback / dispute)** : contestation d'un paiement par l'élève auprès de sa banque.
- **Solde négatif** : solde d'un compte connecté inférieur à zéro après remboursements ou litiges.
- **Garde (hold)** : créneau mis de côté pendant le paiement ou l'accord parental.
- **Semaine type** : disponibilités répétées chaque semaine.
- **DAC7** : directive européenne de déclaration fiscale des revenus des vendeurs de plateformes.
- **KYC** : vérification d'identité du coach par Stripe.

---

## Annexe A. Premier coach de test

Source : `kerigan-coaching.com` (pages « À propos », « Mes services », « Comment se déroule un coaching »,
« Mes expériences »), lues le 2026-10-23. **Seul ce que le site affiche est repris.** À confirmer avec le coach
(Q76 à Q78).

| Champ | Valeur relevée |
| --- | --- |
| Nom affiché | Arnaud Roulin « Kerigan » |
| Localisation | Fontainebleau, France |
| Accroche | Coach League of Legends |
| Présentation | « Joueur passionné de League of Legends depuis la création du jeu, il accompagne les joueurs qui veulent progresser de façon efficace et durable. Il propose des sessions de coaching individuelles sur Discord, avec analyse du gameplay, des prises de décision et des points qui freinent la progression, ainsi qu'un suivi personnalisé. » |
| Parcours | Assistant Coach de la Team Suisse pour l'Esport Nation Cup 2026 (en cours) ; Head coach de Lille Esport en Division 2 ; Head coach pour Zephir Esport à l'invitational de la LFL ; review approfondie avec le joueur Bwipo (rôle non précisé) |
| Méthode | 1. Explication : le coach expose son point de vue et sa méthodologie. 2. Apprentissage : exercices visuels, écrits ou oraux, adaptés au profil. 3. Consolidation : répétition des exercices, questions de révision. 4. Maîtrise / évolution : approfondissement du raisonnement et des points forts. |
| Offres | Coaching individuel (1 h, 25 €) ; Coaching équipe (1 h, 25 €) ; Coaching DuoQ (1 h, 25 €) ; Formations de coach (1 h, 25 €) |
| Condition | Réservé aux joueurs ayant un compte League of Legends actif |
| Réservation actuelle | Par e-mail ou Discord, après un premier échange (remplacée par la réservation en ligne) |

Points à confirmer avec lui, car le site se contredit ou reste flou :
- le pied de page est signé « Simon Roulin » alors que le nom affiché est Arnaud Roulin ;
- la page « À propos » cite KC Kamiloo, KCBS Koala et Bwipo comme anciens joueurs coachés, mais la page « Mes
  expériences » ne reconnaît aucun lien de coaching avec les deux premiers ;
- aucune année de parcours, aucun résultat, aucun poste, aucune langue ;
- une « offre spéciale et gratuite » (rapport personnalisé à partir de 4 séances par mois) sans prix ni
  conditions précises.

Ses coordonnées (e-mail, Discord) restent **privées** sur Le Cercle.

---

## Annexe B. Sources

Documentation officielle Stripe consultée pour ce dossier :
- Types de paiements Connect : https://docs.stripe.com/connect/charges
- Types de comptes connectés : https://docs.stripe.com/connect/accounts
- Inscription Express et Account Links : https://docs.stripe.com/connect/express-accounts et
  https://docs.stripe.com/connect/hosted-onboarding
- Paiements directs : https://docs.stripe.com/connect/direct-charges
- Paiements depuis la plateforme : https://docs.stripe.com/connect/destination-charges
- Remboursements et litiges : https://docs.stripe.com/connect/marketplace/tasks/refunds-disputes
- Autorisation puis capture : https://docs.stripe.com/payments/place-a-hold-on-a-payment-method
- Autorisations étendues : https://docs.stripe.com/payments/extended-authorization
- Tarifs (à confirmer en France) : https://stripe.com/en-fr/pricing et https://stripe.com/en-fr/connect/pricing
- Politique Riot Games pour les développeurs :
  https://support-developer.riotgames.com/hc/en-us/articles/22698735834515

Documents du projet liés : `docs/coaching.md` (cahier des charges v2, à réécrire après ce questionnaire),
`docs/legal.md`, `docs/roles-administration.md`, `docs/journal-audit.md`.
