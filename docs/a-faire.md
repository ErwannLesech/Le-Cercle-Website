# Ce qui reste à compléter

Relevé du 2026-10-09 (passe globale sur le code). Les éléments sont rangés par
ce qui les bloque : une information à obtenir du client, un compte à créer, ou
une décision à faire valider.

## Informations à obtenir du client (Aton)

| Quoi | Où | État |
| --- | --- | --- |
| Forme juridique, dénomination, SIREN/SIRET, directeur de la publication | `frontend/src/legal/entity.ts` | Fait le 2026-10-10 (EI d'Antoine Debreil) |
| Téléphone de l'éditeur (Antoine Debreil) | `frontend/src/legal/entity.ts` (`phone`) | Manquant : exigé par la LCEN pour un éditeur professionnel, cf. `docs/legal.md` (l'adresse du siège est publiée depuis le 2026-10-10) |
| Adresse de contact et RGPD | `frontend/src/data/socials.ts` (`CONTACT_EMAIL`) | Boîte Gmail provisoire, à remplacer par une adresse au nom de domaine |
| Identifiants Discord de l'organigramme | `frontend/src/data/about.ts` (`discordId` de `ORG_HEADS` et `ORG_BRANCHES`) | Vides : tant qu'ils ne sont pas renseignés, initiales à la place des photos et pas de clic vers la fiche |
| Histoire de la structure (frise) | `frontend/src/data/about.ts` (`HISTORY`) | Texte provisoire, sans dates |
| Valeurs (Focus, Respect, Détermination) | `frontend/src/data/about.ts` (`VALUES`) | À valider avec Aton |
| Pseudos des réseaux | `frontend/src/data/socials.ts` | Recopiés tels que fournis (`lecercle_0ff`, `lecercle.0ff`, `lecercle.off`) : vérifier zéro / lettre « o » |

`legalIsIncomplete` (`legal/documents.ts`) reste vrai tant qu'un `À COMPLÉTER` subsiste (faux depuis le 2026-10-10).

## Comptes et services à créer ou configurer

- **Twitch et YouTube du Cercle** : ceux d'Aton (`@at0n_1`, `@ATON__1-d3s`) sont affichés en attendant
  (`provisional: true` dans `socials.ts`, hors données structurées). Les remplacer dès que les comptes existent.
- **Clé Riot de production** : le projet tourne avec une clé de développement (budget d'appels presque
  saturé par les deux suivis périodiques, cf. `docs/joueurs-riot.md`). Demande en cours : Riot vérifie la
  propriété du site via `https://www.le-cercle-esport.fr/riot.txt` (`frontend/public/riot.txt`, servi tel quel par
  Caddy, hors routes du SPA). Ne pas le supprimer ni en changer le contenu tant que la clé n'est pas validée.
- **Twitch EventSub** : `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `TWITCH_EVENTSUB_CALLBACK_URL` et
  `TWITCH_EVENTSUB_SECRET` valent encore `changeme` ou sont vides dans `.env.example` ; sans eux, le badge
  « En direct » ne s'allume pas (cf. `docs/createurs-twitch.md`).
- **Nom de domaine** : `www.le-cercle-esport.fr` est utilisé dans `entity.ts` et `deploy/Caddyfile`, mais le
  domaine n'est pas confirmé par le client (cf. `docs/mise-en-production-recrutement.md`, étape 1).
- **Notifications de recrutement** : bot Discord (`DISCORD_BOT_TOKEN`, salons et rôles) et SMTP
  (`SMTP_*`, `RECRUITMENT_EMAIL_TO`) à renseigner, ainsi que `SITE_URL`.
- **Bot du classement** : `DISCORD_LADDER_APP_ID`, `DISCORD_LADDER_PUBLIC_KEY`, `DISCORD_LADDER_BOT_TOKEN`,
  `DISCORD_LADDER_GUILD_ID`, puis l'URL des interactions côté Discord (cf. `docs/discord-classement.md`).
- **Modération des actualités** : `DISCORD_MODERATION_CHANNEL_ID` et `DISCORD_MODERATION_ROLE_IDS`.
- **Secrets de production** : `POSTGRES_PASSWORD`, `SECRET_KEY`, `DISCORD_CLIENT_*` valent `changeme` dans
  `.env.example`, `SESSION_COOKIE_SECURE=true` et `ADMIN_DISCORD_IDS` à poser sur le serveur.
- **Search Console** : soumettre `sitemap.xml` et demander l'indexation de l'accueil (cf. `docs/seo.md`).

## Décisions développeur à faire valider par le client

Chacune est notée « à valider avec le client » dans `CLAUDE.md` ; les écarts au DAT signé à présenter sont :

- menus Coaching et Boutique masqués au lieu de « visibles mais non actifs » (DAT §4.1.1) ;
- module Équipes, refonte de l'accueil, pages légales, SEO, journal d'audit, rôles d'administration ;
- fiches joueurs : certification, verrouillage de modération, récit modifiable par le joueur ;
- actualités de la communauté (likes, contributions de membres certifiés, modération) ;
- événements (modèle dédié, formats de phase), partenaires (niveaux), créateurs (réseaux, spécialité) ;
- 9 rôles de candidature au lieu de 4 ;
- PostgreSQL en conteneur sur le VPS (pas d'offre managée) : sauvegardes rapatriées sur le poste
  d'Erwann (`docs/sauvegardes.md`, mise en place du cron et de la tâche planifiée à faire) ;
- dépendances ajoutées sur demande : `gsap`, `Pillow`.

## Fonctionnel non construit

- Export et suppression des données personnelles à la demande (le modèle le permet : `deletion_requested_at`).
- Liste admin des candidatures et passage « Créateur » vers la table `creators` (contrainte n°6).
- Lots 2 (Coaching) et 3 (Boutique) : hors périmètre, entrées de menu masquées.
- Prérendu des pages publiques (aperçus Discord, X et Bing ne voient que le HTML statique).
- Effets de fluidité (transition de page, défilement continu) : à valider sur maquette avec le client.
- Import de brackets (Challonge, start.gg) : les tables sont prêtes, l'import ne l'est pas.

## Petits points relevés pendant la passe

- Le podium d'équipes compte Master 0 LP comme zéro et les paliers en dessous en négatif (Diamant I 10 LP = -90,
  Émeraude I 90 LP = -410), cf. `team_points` : un total d'équipe peut donc être négatif.
- Les textes d'accroche des pages (`i18n/da.ts`, `heroes`) viennent du kit d'Aton et restent volontairement
  dans sa voix, plus lyrique que le reste du site.

## Coaching payant (Lot 2)

Détail et procédure : `docs/coaching.md`.

- Recette en mode test Stripe (jalon J9), en interface : liste, profil, calendrier, mobile 360 px, clavier.
- Points légaux bloquants avant la mise en production : médiateur (L1), droit de rétractation (L2),
  approbation Riot (L5) ; libellés définitifs des CGV et de la charte par un juriste.
- Compte Stripe de production d'Antoine, endpoint webhook Connect de production, variables du VPS.
- SMTP du Cercle et `SITE_URL` en production (e-mails aux représentants légaux).
- Comptes connectés créés par l'API Accounts v1 (`POST /v1/accounts`), qui exige le réglage « Accounts v1
  support » sur les plateformes récentes. Migration vers Accounts v2 (`/v2/core/accounts`) à prévoir si
  Stripe retire ce réglage.
