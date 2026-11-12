# Légalité du site : pages légales, données, cookies, tracking, ventes

> Je ne suis pas juriste : les textes livrés sont une base solide, fidèle au
> code, mais ils doivent être relus (idéalement par un juriste ou via un
> générateur/relecture CNIL) avant l'ouverture au public. Décision développeur
> du 2026-10-02 (reprise et mise à jour du travail de la branche `feature/legal`
> du 2026-09-25), à valider avec le client (ajout au DAT).

## Ce qui est livré

| Page | Route | Source du texte |
|---|---|---|
| Mentions légales | `/mentions-legales` | `frontend/src/legal/documents.ts` |
| CGU | `/cgu` | idem |
| Politique de confidentialité | `/confidentialite` | idem |
| Cookies et stockage local | `/cookies` | idem |
| CGV du coaching (premier jet, à valider par un juriste) | `/cgv-coaching` | `frontend/src/legal/coaching.ts` |
| Charte du coach (premier jet, à valider par un juriste) | `/charte-coach` | idem |

- Textes FR et EN, gabarit unique `frontend/src/pages/Legal.tsx` (sommaire,
  liens croisés), mis en forme dans la DA Saison 1 (`.legal-*` dans `da.css`).
- **Identité de l'éditeur : `frontend/src/legal/entity.ts`**, seul endroit à
  renseigner (aussi lu par le pied de page et la page Partenaires pour
  l'adresse de contact). Tout ce qui vaut `À COMPLÉTER` est à obtenir auprès du
  client : forme juridique, dénomination, siège, SIREN/RNA, directeur de la
  publication (nom complet). L'adresse de contact et RGPD vient de
  `frontend/src/data/socials.ts` (`CONTACT_EMAIL`, 2026-10-09) : c'est une boîte
  Gmail, à remplacer par une adresse au nom de domaine du Cercle quand il existe.
  Déjà renseignés :
  l'adresse du site (`www.le-cercle-esport.fr`, cf. `deploy/Caddyfile`) et
  l'hébergeur OVH SAS (siège de Roubaix), **à confirmer** avec l'offre VPS
  réellement commandée.
- `LEGAL_VERSION` (`entity.ts`) et `TERMS_VERSION` (backend, `app/core/config.py`,
  enregistrée dans `users.terms_version`) sont alignées sur `2026-10-10` (identité de l'éditeur renseignée ; la version
  `2026-10-09` couvrait la création automatique de la fiche à l'inscription, cf. `docs/equipes.md`). À changer ensemble
  quand les CGU ou la politique évoluent.
- **Pied de page restructuré** (`Footer.tsx`) : une seule grille de quatre colonnes
  (marque, **Le site**, **Contact** (Discord, email, Partenariats, Recrutement),
  **Légal**), puis le copyright en bas à gauche avec le disclaimer Riot
  (contrainte n°2). L'ancien bloc « La communauté / Rejoindre le Discord » a
  disparu ; Partenaires et Recrutement ne sont plus répétés dans la navigation.

## Identité de l'éditeur : renseignée le 2026-10-10

D'après la réponse du client du 2026-10-01 : **entreprise individuelle (EI) d'Antoine Debreil**, SIREN
106 566 797, SIRET 106 566 797 00010, directeur de la publication et référent RGPD : Antoine Debreil.
Hébergeur : OVH SAS, avec son numéro de téléphone. Le texte Riot est désormais celui de la politique
développeur (`isn't`, `doesn't`, virgule après « Riot Games »), affiché dans le pied de toutes les pages et
dans les mentions légales.

**Points restés ouverts** (vérifiés sur la législation en vigueur, cf. `LEGAL_ENTITY` dans `entity.ts`) :

1. **Adresse publiée, téléphone manquant.** Une EI est un éditeur *professionnel* : la LCEN (article 1-1,
   depuis la loi du 21 mai 2024, ex-article 6-III) impose nom, prénom, domicile et téléphone, et l'anonymat
   (identité confiée à l'hébergeur seul) est réservé aux éditeurs *non professionnels*. Le défaut de mention est
   puni d'un an de prison et 75 000 € d'amende pour une personne physique. L'adresse du siège déclarée par le
   client est publiée depuis le 2026-10-10 (décision du développeur). **Le téléphone d'Antoine Debreil n'a pas
   été communiqué** : renseigner `phone` dans `entity.ts` (les pages affichent la ligne dès qu'elle existe).
   Si l'adresse est un domicile que l'on veut protéger, la voie propre est une adresse de domiciliation
   (adresse déclarée de l'entreprise, qui peut être distincte du domicile).
2. **Adresse de contact** : le client a laissé « [adresse mail pro] » non renseignée ; la boîte Gmail
   provisoire reste en place (`CONTACT_EMAIL`).
3. **Polices** : le client indique des polices hébergées chez nous (`@fontsource`), mais le code charge encore
   Google Fonts (`frontend/index.html`) et `@fontsource` n'est pas une dépendance du projet. Les textes
   continuent donc de citer Google Fonts, ce qui est exact. À retirer des deux langues de `documents.ts` (liste
   des destinataires et « Contenus de tiers ») dès que le changement est fait.
4. **Thème et langue** (`localStorage`) : le client les juge exemptés de consentement. La CNIL ne les cite pas
   dans sa liste d'exemptions publiée ; le risque est faible (données qui ne quittent pas l'appareil, choix de
   l'utilisateur), mais l'exemption n'est pas écrite noir sur blanc.
5. **TVA** : `vatNumber` reste vide ; à renseigner si l'EI est assujettie, sinon envisager la mention
   « TVA non applicable, art. 293 B du CGI » (franchise en base).
6. **Registre des traitements** (document interne) : le client en annonce quatre (comptes, classement,
   candidatures, coaching du Lot 2). Le site en réalise davantage : profils joueurs, notes et actualités
   communautaires, créateurs, journal d'audit, journaux serveur, sauvegardes (cf. tableau ci-dessous). Le
   coaching n'existe pas encore (Lot 2).

## Ce qui a changé depuis la rédaction du 2026-09-25

Les textes ont été remis à niveau avec le code actuel : cookie
`lc_pending_signup` (confirmation RGPD à la première inscription), fiche joueur
modifiable depuis `/compte`, comptes Riot liés depuis le site ou le bot
(`/lier`, `/delier`), journal d'audit (12 mois), sauvegardes de la base,
thème « système », hébergeur OVH. Nouvelles sections « Signaler un contenu »
(mentions) et « Ton profil joueur » (CGU).

## Ce que le site collecte (source des textes)

| Donnée | Où | Base légale | Durée |
|---|---|---|---|
| ID, pseudo, avatar, bannière Discord, langue, thème, date/version des CGU | `users` (connexion Discord, scope `identify`) | consentement | jusqu'à suppression du compte |
| Profil Discord mis de côté pendant la confirmation d'inscription | cookie signé `lc_pending_signup` | consentement (geste de confirmation) | 10 min |
| Pseudo, poste, pays, arrivée, récit, réseaux, photo, `discord_id` | `players` (saisi par la personne ou l'admin) | consentement / accord de la personne | tant que la fiche existe |
| Rôle, pseudo/Riot ID, contact, lien, motivation | `applications` | consentement (case cochée) | 12 mois (`purge_after`), sauf candidature acceptée |
| Riot ID, puuid, icône, niveau, rang SoloQ/Flex, LP, V/D, champions, historique de NOS comptes, partie en cours | `riot_*` | intérêt légitime (joueurs) / consentement (comptes liés par la personne) | tant que le compte est lié |
| Fiche créateur | `creators` | accord de la personne | tant que la fiche existe |
| Qui a modifié quoi (texte avant/après), sans IP | `audit_logs` | intérêt légitime (modération) | 12 mois (`AUDIT_RETENTION_DAYS`) |
| Cookies `lc_session` (14 j), `lc_oauth_state` (10 min), `lc_pending_signup` (10 min) | navigateur | strictement nécessaires (exemptés) | - |
| `localStorage` langue/thème, `sessionStorage` annonce | navigateur | exemptés (préférence demandée par l'utilisateur) | - |
| Journaux serveur (IP, date, page) | Caddy (stdout Docker) / uvicorn | intérêt légitime (sécurité) | **12 mois max : à configurer sur le VPS** |
| IP en mémoire pour l'anti-abus | `request_limit`, jamais écrite en base | intérêt légitime | quelques heures, en RAM |
| Sauvegardes de la base | `deploy/backup-postgres.sh` | intérêt légitime | 14 jours (`BACKUP_KEEP_DAYS`) |
| Coaching : séance (coach, offre, date, prix, commission, statut, note, pseudos des participants, cases cochées horodatées avec la version des textes, compte rendu) | `bookings`, `booking_participants` | exécution du contrat, obligations comptables | 10 ans |
| Coaching : date de naissance de l'élève (calcul d'âge seulement, jamais montrée au coach) | `student_profiles` | exécution du contrat (vérification d'âge) | tant que le compte existe |
| Coaching : e-mail du représentant légal, jeton haché, preuve d'accord (date, version, empreinte d'IP salée) | `parental_consents` | consentement du représentant légal | demande non acceptée : 30 jours après expiration ; preuve : 12 mois après la fin de validité (12 mois) |
| Coaching : identifiants Stripe du paiement, de la charge, de la commission, des remboursements et litiges (aucune donnée de carte, aucun e-mail de paiement) | `payments`, `refunds`, `disputes` | exécution du contrat, obligations comptables | 10 ans |
| Coaching : événements reçus de Stripe (identifiant, type, compte) | `stripe_events` | intérêt légitime (idempotence) | 12 mois |
| Coaching : coach (nom affiché, SIRET, Discord / visio privés, références, compte Stripe Express) | `coaches`, `coach_references` | contrat de coach, obligations légales (DAC7) | tant que le coach est actif, puis 10 ans pour les données liées aux paiements |
| Coaching : journal des actions d'administration et des remboursements | `coaching_audit_log` | intérêt légitime, obligations comptables | conservé avec les paiements |

Sous-traitant ajouté par le coaching : **Stripe Payments Europe, Ltd.** (Irlande), paiements et comptes connectés
des coachs (identité et coordonnées bancaires des coachs collectées par Stripe, pas par le site). Les textes
du coaching sont dans `frontend/src/legal/coaching.ts` ; `LEGAL_VERSION` et `TERMS_VERSION` sont passés au
2026-11-12 (profil public des coachs : public visé, joueurs accompagnés avec leur accord, liens publics).
Points juridiques bloquants avant la mise en production du coaching : cf. `docs/coaching.md`.

## Points à traiter avant la mise en production

1. **Google Fonts** (`frontend/index.html`) : le navigateur envoie l'IP du visiteur
   à Google. Des juridictions européennes (Munich, 2022) ont jugé cela contraire
   au RGPD sans consentement. La politique le mentionne honnêtement, mais la
   vraie solution est d'**héberger les polices soi-même** (Anton, Shippori
   Mincho B1, Zen Kaku Gothic New → fichiers `.woff2` dans `frontend/public/fonts` + `@font-face`,
   ou le paquet `@fontsource/*`, ce qui demande une nouvelle dépendance donc ta
   confirmation). Une fois fait : retirer la ligne « Google Fonts » des deux
   langues dans `documents.ts` (destinataires + contenus de tiers).
2. **Suppression de compte en libre-service** : la colonne
   `users.deletion_requested_at` existe mais aucune page/endpoint ne l'utilise.
   Les textes disent « demande par email » (réaliste aujourd'hui). Un bouton
   « Supprimer mon compte » + « Exporter mes données » dans les Paramètres est
   l'étape suivante (DAT §5 : export/suppression « prévus »).
3. **Journaux serveur** : fixer la rétention à 12 mois maximum (logrotate ou
   Docker `max-size`/`max-file`), sinon la politique dit faux. Le
   `docker-compose.yml` de production n'a pas été touché (confirmation requise,
   CLAUDE.md). Si les sauvegardes sont copiées hors du VPS, aligner aussi leur
   durée sur les « 14 jours » annoncés dans la politique.
4. **Registre des traitements** (art. 30 RGPD) : le tableau ci-dessus en est la
   matière première ; à recopier dans un document interne du Cercle.
5. **Mineurs** : j'ai retenu 15 ans (majorité numérique française) pour
   l'inscription. Les joueurs de moins de 15 ans exigent l'accord parental ; à
   valider avec le client (Discord impose déjà 13 ans minimum).
6. **Clé Riot Production** : Riot exige des CGU/politique de confidentialité
   publiées pour valider la demande de clé : ces pages y contribuent.

## Cookies, tracking : quoi mettre en place, et comment

**Aujourd'hui : rien à afficher.** Uniquement des traceurs « strictement
nécessaires » ou de préférence, exemptés de consentement (CNIL). Donc **pas de
bandeau cookies** : en mettre un pour rien serait même trompeur.

### Si vous voulez mesurer l'audience
- **Solution sans bandeau** : un outil d'analytics *exempté* par la CNIL
  (configuration stricte : pas de croisement, pas de cookies persistants
  partagés, données anonymes) : **Matomo** auto-hébergé configuré « exempt »
  ou **Plausible** / **Umami** (sans cookie, auto-hébergeables, dans l'esprit
  « pas de dépendance propriétaire » du CLAUDE.md). C'est ma recommandation :
  simple, pas de bandeau, à mentionner dans la page Cookies.
- **Google Analytics 4, Meta Pixel, TikTok Pixel** : bandeau de consentement
  obligatoire *avant* tout dépôt, bouton « Refuser » aussi visible que
  « Accepter », consentement conservé 6 mois, retrait possible à tout moment
  (lien « Gérer mes cookies » dans le pied de page). Cela demande une page de
  préférences et le chargement conditionnel des scripts. À éviter tant que
  vous n'avez pas un vrai besoin marketing.

### Boutique / merchandising (Lot 3)
Ajouts nécessaires au moment du lot :
- **CGV** (identité du vendeur, prix TTC, frais de livraison, délais, paiement,
  garanties légales de conformité, **droit de rétractation de 14 jours** sauf
  produits personnalisés), **médiateur de la consommation** (obligatoire),
  case « j'ai lu et j'accepte les CGV » non précochée, bouton « Commander avec
  obligation de paiement ».
- **Paiement** : déléguer à un prestataire certifié (Stripe, Mollie, PayPal),
  ne jamais stocker de numéro de carte. Cela ajoute un flux de paiement, donc
  **confirmation explicite** requise (CLAUDE.md).
- **Données** : adresse de livraison, email, historique de commandes → nouvelle
  section dans la politique (base : exécution du contrat ; conservation
  factures **10 ans**, obligation comptable), sous-traitants (transporteur,
  paiement). Mise à jour de `LEGAL_VERSION` et nouvelle acceptation.
- Si la boutique passe par une plateforme (Shopify, Printful…), elle devient
  un sous-traitant/destinataire à citer.

### « Vendre des activités du site à des tiers » : deux cas très différents
1. **Vendre/louer des données d'utilisateurs** (listes, profils, comportement)
   : à proscrire. Base légale quasi impossible à obtenir proprement, exige un
   consentement spécifique, libre, éclairé et révocable, et la politique de
   confidentialité actuelle affirme le contraire (« ni vendues, ni louées »).
   Pour le Cercle, le risque réputationnel dépasse largement le gain.
2. **Monétiser l'audience sans céder de données personnelles** : sponsoring et
   partenariats (déjà le modèle des Partenaires), bannières *statiques* choisies
   par vous (pas de régie publicitaire → aucun cookie), contenus sponsorisés
   (à signaler « Sponsorisé » : loi française sur l'influence commerciale),
   affiliation (liens tracés côté partenaire, à mentionner). Rien de tout cela
   ne nécessite de bandeau tant qu'on ne dépose pas de traceur.
   Une **régie publicitaire programmatique** (Google AdSense…) en revanche =
   bandeau de consentement + refonte des textes.

   Si un jour un partenaire veut recevoir les candidatures ou les contacts de
   la communauté, il faut : un consentement spécifique et distinct à
   l'inscription (« j'accepte que mes coordonnées soient transmises à… »),
   jamais une case groupée avec les CGU, et la mention du partenaire dans la
   politique.

### Autres fonctions à anticiper
- **Newsletter / emails marketing** : consentement explicite, lien de
  désinscription, ce n'est pas couvert par la connexion Discord.
- **Commentaires, contenus d'utilisateurs** : procédure de signalement (LCEN),
  statut d'hébergeur, modération.
- **Riot Production** : les CGU Riot interdisent de vendre l'accès aux données
  Riot ou de les monétiser directement ; à garder en tête pour toute idée de
  vente adossée au classement.
