# Coaching (Lot 2) - cahier des charges v2

Réservation et paiement de séances de coaching entre des coachs indépendants et des joueurs ayant un
compte sur le site. **Les séances sont payantes dès le lancement**, au prix fixé par chaque coach ; Le Cercle
prélève une commission réglable.

**État : brouillon à valider avec Erwann avant toute nouvelle ligne de code.** Une première version
(phase 1 sans paiement) existe sur la branche `feature/coaching`. Elle contenait des choix non demandés
(séances gratuites, bandeau « test », coachs fictifs, champ « exercé sous le nom ») : ils sont retirés
dans cette v2. La section 10 dit ce qui est conservé, modifié ou supprimé.

## 1. Principes

1. **Payant dès le premier jour.** Aucune offre gratuite. Le prix est libre, fixé par le coach, avec un
   plancher et un plafond réglables par l'administration. Le coach voit sa part nette au moment de saisir
   son prix.
2. **Tout se passe sur le site.** La réservation et le paiement ne se font jamais en dehors de la
   plateforme : les coordonnées privées d'un coach (e-mail, Discord) ne sont pas publiques ; le lien ou
   l'identifiant de visio n'est donné à l'élève qu'une fois la séance payée et confirmée.
3. **Le Cercle ne détient jamais les fonds** : paiement et reversement passent par Stripe Connect.
4. **Rien d'inventé.** Un profil ne montre que ce que le coach a renseigné ; une référence n'est marquée
   « vérifiée » qu'après contrôle d'un administrateur.
5. **Un agenda lisible d'un coup d'œil** : l'élève voit la semaine du coach, ce qui est libre, ce qui est
   déjà pris (case barrée d'une croix rouge, avec légende), et réserve en un clic.

## 2. Acteurs et parcours

| Acteur | Ce qu'il fait |
| --- | --- |
| Élève | Parcourt les coachs, ouvre un profil, choisit une offre puis un créneau dans le calendrier, paie, reçoit le lien de visio et des rappels, peut annuler selon la politique, laisse un avis (phase ultérieure). |
| Représentant légal | Pour un élève de moins de 18 ans : donne son accord par un lien reçu par e-mail (et, selon la décision n°14, paie lui-même). |
| Coach | Remplit son profil, ses offres et son calendrier, ouvre son compte Stripe pour être payé, confirme ou refuse (si la validation manuelle est activée), clôture les séances, écrit un compte rendu. |
| Administrateur (permission `coaching`) | Crée le profil d'un coach, vérifie ses références, valide ou suspend, règle commission et délais, gère litiges et remboursements. Tout est journalisé. |

Parcours de réservation (élève) : profil du coach > offre > créneau dans le calendrier > récapitulatif
(prix, rappel que le coach ne joue jamais sur le compte de l'élève, renonciation au droit de rétractation)
> paiement Stripe > confirmation, ajout à l'agenda, message privé Discord.

## 3. Fiche d'un coach

Contenu (inspiré d'un vrai site de coach, voir l'annexe A) :

| Bloc | Contenu | Visible |
| --- | --- | --- |
| Identité | Nom affiché, photo, accroche (FR, EN facultative), localisation (facultative) | public |
| Présentation | Texte libre FR/EN, vidéo de présentation facultative | public |
| Parcours | Lignes typées : équipe coachée, palmarès, expérience (titre, structure, rôle, année, lien de preuve) ; badge « vérifié » posé par un administrateur | public |
| Méthode | Étapes du déroulé d'un coaching (titre + texte, 3 à 6 étapes) | public |
| Faits | Postes coachés, langues, spécialités | public, **grille de deux lignes et deux colonnes** |
| Offres | Titre, description, durée, prix, nombre de participants, séance seule ou série | public |
| Transparence | Badge « Membre du Cercle » (posé par l'administration), badge « Indépendant déclaré » (SIRET renseigné) | public |
| SIRET, fuseau, lien de visio | Statut professionnel et réglages | privé (coach et administration) |

Le champ « exercé sous le nom » est **supprimé** (il n'apportait rien à l'élève). Le SIRET reste privé et
sert à l'inscription Stripe et à la mention « Indépendant déclaré ».

## 4. Offres

Un coach peut proposer plusieurs offres. Chacune a : titre, description, durée (15 min à 8 h), prix en
euros TTC, type de séance.

| Type | Participants | Notes |
| --- | --- | --- |
| Individuel | 1 | cas de base |
| Duo | 2 | un seul payeur, le second participant est renseigné par son pseudo (décision n°9) |
| Équipe | 3 à 5 | idem |
| Formation de coach | 1 | une offre comme une autre, destinée aux coachs |

Une offre peut être une **série** de N séances à intervalle régulier, payée en une fois (décision n°10).
Aucune offre gratuite : le prix doit respecter le plancher et le plafond fixés par l'administration.

## 5. Agenda

### 5.1 Côté coach : définir ses disponibilités
- **Semaine type** : le coach peint ses plages sur une grille semaine (jours en colonnes, heures en
  lignes, cellules de 30 minutes). Elle se répète chaque semaine.
- **Exceptions** : sur une semaine précise, il ouvre un créneau en plus ou bloque une période (congés).
- Il voit en même temps ses séances réservées, par statut (à confirmer, confirmée, en attente de
  paiement).
- Les horaires sont saisis dans le fuseau du coach.

### 5.2 Côté élève : le calendrier du coach
Le profil d'un coach affiche une **vue semaine** (navigation semaine précédente / suivante) dans le fuseau
de l'élève. Chaque cellule de 30 minutes a un état, rappelé par une **légende** toujours visible :

| État | Rendu | Cliquable |
| --- | --- | --- |
| Libre | fond clair, bordure encre | oui, si la durée de l'offre choisie tient dans la plage libre |
| Réservé | fond gris barré d'une **croix rouge** | non |
| En cours de réservation par quelqu'un d'autre | gris hachuré | non, redevient libre à l'expiration |
| Fermé (hors plage du coach, congés, délai de prévenance, passé) | fond neutre | non |
| Mon créneau (si l'élève a déjà une séance ici) | accent rouge plein | non |

Un créneau n'indique jamais qui l'a réservé. Le choix de l'offre précède la sélection : la durée détermine
combien de cellules se colorent au survol.

### 5.3 Règles
- Pas de chevauchement possible (verrou sur le coach pendant la réservation).
- Délai minimum avant une séance et horizon de réservation réglables (par défaut 12 h et 60 jours).
- Le créneau est mis de côté pendant le paiement (15 minutes), puis libéré s'il n'aboutit pas.

## 6. Réservation, paiement et remboursement

### 6.1 Statuts d'une séance
`awaiting_guardian` (mineur) > `awaiting_payment` > `pending_coach` (si validation manuelle) >
`confirmed` > `completed` ou `no_show` ; `cancelled` possible avant la séance.

### 6.2 Paiement : Stripe Connect
- Chaque coach ouvre un compte **Express** Stripe (vérification d'identité et virements par Stripe). Il ne
  peut être réservé qu'une fois son compte prêt à encaisser.
- Paiement par **Stripe Checkout** (page hébergée : aucune donnée de carte chez nous), avec la commission
  de la structure prélevée automatiquement (`application_fee_amount`).
- Intégration par l'**API REST de Stripe via `httpx`** (déjà une dépendance du projet) : aucune dépendance
  ajoutée.
- **Webhooks** (signature vérifiée, idempotence) pour confirmer le paiement, plus une **vérification au
  retour** de Stripe : en local, sans webhook, la séance se confirme quand même.
- Reçu envoyé par Stripe. Variables : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, jamais en dur.
- Mode test de Stripe pour tout le développement.

### 6.3 Commission
Pourcentage du prix, par défaut 10 %, réglable dans l'administration, **copié sur chaque séance** (le
changer ne touche pas les séances existantes). Prélevée sur la part du coach : l'élève paie le prix
affiché. Les frais Stripe sont à répartir (décision n°6).

### 6.4 Annulation et remboursement
Politique à fixer (décision n°7). Principe retenu : annulation par le coach ou par l'administration =
remboursement intégral automatique ; annulation par l'élève = remboursement intégral jusqu'à N heures avant
la séance, aucun après.

### 6.5 Élèves mineurs
Accord d'un représentant légal pour tout moins de 18 ans, âge minimum 13 ans. Parcours : l'élève
renseigne son représentant, qui reçoit un e-mail avec un lien (accord, puis paiement selon la décision
n°14). Le créneau est gardé 48 h en attendant.

## 7. Interface

- **Profil d'un coach** : deux colonnes. À gauche, la fiche (présentation, faits en grille 2 x 2,
  parcours, méthode, offres). **À droite, le calendrier et le panneau de réservation occupent la moitié
  de la largeur** de l'écran, collés en haut au défilement. Sous 980 px, le calendrier passe sous la fiche
  et devient une vue jour avec défilement horizontal.
- **Liste des coachs** : cartes avec photo, accroche, postes, langues, « à partir de » le prix, prochain
  créneau.
- **Espace coach** : séances, profil, offres, calendrier (grille semaine), paiements (état Stripe).
- Palette de la DA du site, aucune couleur en dur (variables de `theme.css`).

## 8. Données (changements par rapport à la v1)

| Table | Changement |
| --- | --- |
| `coaches` | + `stripe_account_id`, `stripe_charges_enabled`, `stripe_payouts_enabled`, `location`, `discord_handle` (privé) ; - `legal_name` |
| `coach_method_steps` (nouvelle) | étapes du déroulé : `coach_id`, `position`, `title`, `body` |
| `coach_references` | + `role` (ex. head coach, assistant) |
| `coach_offers` | `price_cents` obligatoire > 0 ; + `participants` (1 à 5) ; `format` supprimé |
| `booking_participants` | + `display_name` pour un participant sans compte (duo, équipe) |
| `payments` (nouvelle) | `booking_id`, `stripe_checkout_session_id`, `stripe_payment_intent_id`, `amount_cents`, `application_fee_cents`, `status`, `refunded_cents` |
| `stripe_events` (nouvelle) | identifiant d'événement unique, pour l'idempotence |
| `users` | `birth_date` (inchangé) |

## 9. Légal

- **Conditions générales de vente** du coaching, acceptées à chaque paiement : prix TTC, commission,
  politique d'annulation, médiation de la consommation.
- **Droit de rétractation** (services à distance, 14 jours) : case obligatoire au paiement, par laquelle
  l'élève demande l'exécution avant la fin du délai et reconnaît perdre son droit une fois la séance
  réalisée.
- **Médiateur de la consommation** à désigner pour l'EI (obligatoire dès la vente aux consommateurs).
- **Loyauté des plateformes** (L111-7) : critères de classement (ordre alphabétique), qualité de
  professionnel du coach, existence d'une commission : déjà affichés.
- **Fiscalité** : TVA de la commission pour l'EI, mention de franchise du coach sur son reçu, déclaration
  DAC7 des revenus des coachs : à valider avec un comptable.
- **Riot Games** : monétiser exige un produit enregistré et approuvé (clé de production). **Le paiement
  ne peut pas ouvrir au public avant cette approbation.** Interdiction écrite du partage de compte et du
  « boost ».
- **RGPD** : données du coaching déjà décrites dans `frontend/src/legal/coaching.ts` ; à compléter avec
  Stripe comme sous-traitant et les durées de conservation des paiements.

## 10. Reprise du code existant

| Élément | Décision |
| --- | --- |
| Calcul des créneaux (`coaching_slots.py`), verrou anti-double réservation, accord du représentant légal, messages Discord, tâche de fond | **Conservés** |
| Tables `coaches`, `coach_offers`, règles et exceptions de disponibilité, `bookings` | **Modifiées** (section 8) |
| Éditeur de disponibilités en liste | **Remplacé** par la grille semaine |
| Panneau de réservation (jours + heures) | **Remplacé** par le calendrier semaine à droite |
| Profil public (faits sur une ligne, « exercé sous le nom ») | **Refait** (section 7) |
| Mentions « gratuit », bandeau « test », `PAYMENTS_AVAILABLE`, CGU « séances gratuites » | **Supprimés** |
| Coachs de démonstration (`coaching_demo.py`) | **Supprimés** ; un premier vrai coach est inséré à la place (annexe A) |

Le code n'est pas repris de zéro : la base (créneaux, concurrence, mineurs) est saine. Ce qui change
touche l'agenda, les offres et le paiement, qui se conçoivent ensemble : d'où ce cahier des charges
avant la prochaine passe unique.

## 11. Décisions à prendre

Chaque question a une recommandation (en gras) : une réponse « ok » suffit.

**Paiement**
1. Compte Stripe : créez un compte Stripe, activez Connect (comptes Express) et fournissez-moi les clés de
   **test** (`sk_test_...`), à mettre dans votre `.env` local, jamais dans le dépôt. **Nécessaire pour voir
   le paiement fonctionner.**
2. Type de charge : **directe sur le compte du coach** (le coach est le vendeur, la structure ne subit pas
   les litiges et facture seulement sa commission) ou depuis la plateforme (la structure est le vendeur).
   À valider avec le comptable ; je pars sur la charge directe.
3. Validation par le coach : **confirmation automatique au paiement** ; ou le coach accepte chaque demande
   (le paiement est alors seulement autorisé puis capturé à l'acceptation, avec une limite de 7 jours).
4. Commission : **10 %** par défaut, réglable (déjà le cas) ; plancher de prix par défaut ?
5. Prix : plancher et plafond par défaut ? **Plancher 10 €, pas de plafond.**
6. Frais Stripe (environ 1,5 % + 0,25 € pour une carte européenne) : **à la charge du coach** (déduits de
   son versement) ou pris sur la commission.
7. Annulation par l'élève : **remboursement intégral jusqu'à 24 h avant, rien après** ; le coach qui
   annule rembourse intégralement.

**Offres**
8. Types d'offres : individuel, duo, équipe, formation de coach (le site de Kerigan en propose quatre) :
   **oui aux quatre**, avec le nombre de participants fixé par le type.
9. Duo et équipe : **un seul payeur**, les autres participants sont saisis par leur pseudo (pas besoin
   de compte). Le prix est-il par séance (**oui**) ou par personne ?
10. Séries et packs (ex. « 4 séances par mois ») : **hors lancement** ; une séance = une réservation.
    La série existante est-elle à retirer pour simplifier ? **Oui, la retirer.**

**Agenda**
11. Cellules de 30 minutes, semaine en cours et suivantes visibles sur 8 semaines : **ok** ?
12. Le coach définit une **semaine type** répétée, avec des exceptions par semaine : **ok**, ou préférez-vous
    qu'il ouvre ses créneaux semaine par semaine à la main ?
13. Un coach peut-il avoir plusieurs séances à la suite sans pause ? **Oui**, avec une pause optionnelle
    réglable par coach (0 par défaut).

**Mineurs et légal**
14. Mineur : le représentant légal reçoit l'e-mail et **paie lui-même** par le lien Stripe (la carte est
    la sienne). Alternative : l'élève paie avec sa propre carte après l'accord.
15. Qui est le médiateur de la consommation de l'EI, et avez-vous un comptable pour la TVA sur la
    commission ? Sans médiateur, la vente aux consommateurs n'est pas conforme.
16. Où en est la clé de production Riot, et peut-on déclarer le coaching à Riot avant l'ouverture ?

**Contenu et interface**
17. Contact du coach : jamais public (**oui**). Son identifiant Discord est affiché à l'élève après
    paiement.
18. Avis des élèves : **hors lancement**, ajoutés après les premières séances.
19. Photo et bannière : téléversement depuis l'espace coach (comme l'administration) plutôt que des
    adresses ? **Oui.**
20. Langues de l'espace coach : le français seul suffit-il ? **Oui pour commencer.**

## 12. Ce dont j'ai besoin pour la passe unique

1. Vos réponses aux questions ci-dessus (une ligne par numéro suffit).
2. Les clés Stripe de test (question 1).
3. L'identifiant Discord du coach de test (pour lier son compte), et son accord pour afficher ses
   informations (annexe A).

## Annexe A. Premier coach de test, d'après son site public

Source : `kerigan-coaching.com` (pages « À propos », « Mes services », « Comment se déroule un
coaching », « Mes expériences »), lues le 2026-10-23. Seul ce que le site affiche est repris.

| Champ | Valeur relevée |
| --- | --- |
| Nom affiché | Arnaud Roulin « Kerigan » |
| Localisation | Fontainebleau, France |
| Accroche | Coach League of Legends |
| Présentation | « Joueur passionné de League of Legends depuis la création du jeu, il accompagne les joueurs qui veulent progresser de façon efficace et durable. Il propose des sessions de coaching individuelles sur Discord, avec analyse du gameplay, des prises de décision et des points qui freinent la progression, ainsi qu'un suivi personnalisé. » |
| Parcours | Assistant Coach de la Team Suisse pour l'Esport Nation Cup 2026 (en cours) ; Head coach de Lille Esport en Division 2 ; Head coach pour Zephir Esport à l'invitational de la LFL ; travail de review avec le joueur Bwipo (rôle non précisé) |
| Méthode | 1. Explication : le coach expose son point de vue et sa méthodologie. 2. Apprentissage : exercices visuels, écrits ou oraux, adaptés au profil. 3. Consolidation : répétition des exercices, questions de révision. 4. Maîtrise / évolution : approfondissement du raisonnement et des points forts. |
| Offres (1 h, 25 € chacune) | Coaching individuel ; Coaching équipe ; Coaching DuoQ ; Formations de coach |
| Condition | Réservé aux joueurs ayant un compte League of Legends actif |
| Contact (privé sur Le Cercle) | e-mail et Discord indiqués sur son site |

À confirmer avec lui avant de les afficher, car le site se contredit ou reste flou :
- le pied de page signe « Simon Roulin » alors que le nom affiché est Arnaud Roulin ;
- la page « À propos » cite KC Kamiloo, KCBS Koala et Bwipo comme anciens joueurs coachés, mais la page
  « Mes expériences » ne reconnaît aucun lien de coaching avec les deux premiers ;
- aucune année, aucun résultat, aucun poste ni langue n'est indiqué ;
- une « offre spéciale et gratuite » (rapport personnalisé à partir de 4 séances par mois) n'a ni prix ni
  conditions précises : elle n'est pas reprise, la gratuité n'existant pas sur la plateforme.
